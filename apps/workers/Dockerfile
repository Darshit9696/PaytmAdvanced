FROM node:20-alpine
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app

COPY package.json package-lock.json ./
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

COPY packages/db ./packages/db
COPY packages/queue ./packages/queue
COPY apps/workers ./apps/workers

WORKDIR /app/apps/workers
CMD ["npm", "run", "start"]
