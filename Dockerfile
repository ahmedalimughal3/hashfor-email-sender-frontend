FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
# Everything the app writes (settings, logs, leads, saved emails) goes here — mount a persistent volume on /data.
ENV STORAGE_DIR=/data HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node", "server.js"]
