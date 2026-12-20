import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface CounterDocument extends Document<string> {
  _id: string;
  seq: number;
}

const counterSchema = new Schema<CounterDocument>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: "counters", timestamps: false },
);

export const CounterModel: Model<CounterDocument> =
  mongoose.models.Counter ?? mongoose.model<CounterDocument>("Counter", counterSchema);

export async function generateNextSequenceNumber(key: string): Promise<number> {
  const updated = await CounterModel.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  return updated?.seq ?? 1;
}
