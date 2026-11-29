FROM node:20-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json turbo.json ./
COPY apps/user-app/package.json ./apps/user-app/
COPY apps/bank-app/package.json ./apps/bank-app/
COPY apps/merchant-app/package.json ./apps/merchant-app/
COPY apps/docs/package.json ./apps/docs/
COPY apps/workers/package.json ./apps/workers/
COPY packages/db/package.json ./packages/db/
COPY packages/queue/package.json ./packages/queue/
COPY packages/store/package.json ./packages/store/
COPY packages/ui/package.json ./packages/ui/
COPY packages/eslint-config/package.json ./packages/eslint-config/
COPY packages/typescript-config/package.json ./packages/typescript-config/
COPY packages/db/prisma ./packages/db/prisma
RUN npm ci

FROM base AS builder
ARG APP=user-app
ARG NEXT_PUBLIC_USER_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_MERCHANT_APP_URL=http://localhost:3002

ENV NEXT_PUBLIC_USER_APP_URL=${NEXT_PUBLIC_USER_APP_URL}
ENV NEXT_PUBLIC_MERCHANT_APP_URL=${NEXT_PUBLIC_MERCHANT_APP_URL}
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npx prisma generate --schema=packages/db/prisma/schema.prisma
RUN npx turbo run build --filter=${APP}

FROM base AS runner
ARG APP=user-app
ENV APP=${APP}
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/${APP} ./apps/${APP}

WORKDIR /app/apps/${APP}
CMD ["sh", "-c", "npx next start -p ${PORT:-3000} -H 0.0.0.0"]
