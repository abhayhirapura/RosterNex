import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDb(uri = env.mongoUri): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { autoIndex: true });
  return mongoose;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.connection.close();
}
