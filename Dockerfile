FROM node:22-alpine
ENV NODE_ENV=production TZ=Asia/Manila
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN chown -R node:node /app
USER node
CMD ["node", "index.js"]
