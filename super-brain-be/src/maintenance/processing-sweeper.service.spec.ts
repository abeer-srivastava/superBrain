import { Types } from 'mongoose';
import { ProcessingSweeperService, STALE_AFTER_MS, STALLED_MESSAGE } from './processing-sweeper.service';

function setup(staleIds: Types.ObjectId[], pending: string[] | Error) {
  const updateMany = jest.fn().mockReturnValue({ exec: () => Promise.resolve({ modifiedCount: 1 }) });
  const find = jest.fn().mockReturnValue({
    select: () => ({ limit: () => ({ lean: () => ({ exec: () => Promise.resolve(staleIds.map((_id) => ({ _id }))) }) }) }),
  });
  const queue = {
    pendingContentIds: jest.fn(() => (pending instanceof Error ? Promise.reject(pending) : Promise.resolve(new Set(pending)))),
  };
  const sweeper = new ProcessingSweeperService({ find, updateMany } as any, queue as any, { publish: jest.fn() } as any);
  return { sweeper, find, updateMany, queue };
}

describe('ProcessingSweeperService', () => {
  const now = Date.UTC(2026, 0, 1);

  it('looks only for processing items older than the threshold', async () => {
    const { sweeper, find, queue } = setup([], []);
    await expect(sweeper.sweep(now)).resolves.toBe(0);
    expect(find).toHaveBeenCalledWith({ status: 'processing', updatedAt: { $lt: new Date(now - STALE_AFTER_MS) } });
    expect(queue.pendingContentIds).not.toHaveBeenCalled();
  });

  it('marks stale items with no pending job as failed', async () => {
    const stuck = new Types.ObjectId();
    const queued = new Types.ObjectId();
    const { sweeper, updateMany } = setup([stuck, queued], [queued.toString()]);
    await sweeper.sweep(now);
    expect(updateMany).toHaveBeenCalledWith(
      { _id: { $in: [stuck] }, status: 'processing', updatedAt: { $lt: new Date(now - STALE_AFTER_MS) } },
      { $set: { status: 'failed', error: STALLED_MESSAGE } },
    );
  });

  it('leaves items alone when every one still has a job', async () => {
    const id = new Types.ObjectId();
    const { sweeper, updateMany } = setup([id], [id.toString()]);
    await expect(sweeper.sweep(now)).resolves.toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does nothing when the queue cannot be checked', async () => {
    const { sweeper, updateMany } = setup([new Types.ObjectId()], new Error('Redis down'));
    await expect(sweeper.sweep(now)).rejects.toThrow('Redis down');
    expect(updateMany).not.toHaveBeenCalled();
  });
});
