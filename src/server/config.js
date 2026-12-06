export const config = {
  port: Number(process.env.PORT || 3000),
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  mongoUrl: process.env.MONGO_URL || 'mongodb://localhost:27017/voiceaudit',
  concurrency: Number(process.env.WORKER_CONCURRENCY || 2),
  queueName: process.env.QUEUE_NAME || 'audit',
};
