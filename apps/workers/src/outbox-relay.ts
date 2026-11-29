import { prisma } from '@repo/db/client';
import { notificationQueue, webhookQueue } from "@repo/queue";


async function fetchUnpublishedEvents() {
    const events = await prisma.outBox.findMany({
        where: {
            publishedAt: null,
        },
        orderBy: {
            createdAt: 'asc',
        },
        take: 10,
    });

    return events;
}

export async function publishOutboxEvent(event: {
    id: string;
    type: string;
    payLoad: string;
}): Promise<boolean> {
    const payload = JSON.parse(event.payLoad);

    if (event.type === "TRANSFER_COMPLETED") {
        await notificationQueue.add(
            "transfer-notification",
            { eventId: event.id, ...payload },
            { jobId: event.id }
        );
    } else if (event.type === "ONRAMP_SETTLED") {
        await webhookQueue.add(
            "onramp-webhook",
            { eventId: event.id, ...payload },
            { jobId: event.id }
        );
    } else {
        console.error(`Unknown outbox event type "${event.type}" for event ${event.id}`);
        return false;
    }

    // Mark the event as published in the database
    await prisma.outBox.update({
        where: { id: event.id },
        data: { publishedAt: new Date() },
    });

    return true;
}

export async function publishEvents() {
    try {
        const events = await fetchUnpublishedEvents();

        for (const event of events) {
            try {
                await publishOutboxEvent(event);
            } catch (err) {
                console.error(`Failed to publish event ${event.id}`, err);
                // leave publishedAt null -> it gets retried next poll
            }
        }
    } catch (err) {
        console.error("Failed to fetch unpublished events:", err);
    }
}

async function main() {
    while (true) {
        await publishEvents();
        await new Promise((r) => setTimeout(r, 2000)); // poll every 2s
    }
}

if (process.env.DISABLE_WORKER_AUTOSTART !== "true") {
    main().catch(console.error);
}