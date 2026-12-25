FROM node:24-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && mkdir /data && chown node:node /data
COPY server.js ai.js game.js ./
COPY public ./public
ENV DB_PATH=/data/krik.db
USER node
EXPOSE 3000
CMD ["node","server.js"]
