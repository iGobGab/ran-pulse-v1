FROM node:22-alpine

WORKDIR /app

# Install dependencies cleanly using lockfile when available
COPY package.json package-lock.json* ./
RUN npm ci || npm install

# Copy application source
COPY . .

# Build Vite frontend bundle for production
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm", "run", "start:prod"]
