import { Worker } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { createEvent } from 'ics';

const db = new PrismaClient();
const connection = { url: process.env.REDIS_URL || 'redis://localhost:6379' } as any;

const worker = new Worker('reminders', async job => {
  const task = await db.task.findUnique({ where: { id: job.data.taskId }, include: { application: { include: { company: true } } } });
  if (!task || task.done) return { skipped: true };
  const due = new Date(task.dueAt);
  const event = createEvent({
    title: `Reminder: ${task.title}`,
    description: `Follow-up for ${task.application.roleTitle} at ${task.application.company?.name || 'company'}`,
    start: [due.getFullYear(), due.getMonth() + 1, due.getDate(), due.getHours(), due.getMinutes()],
    duration: { minutes: 15 }
  });
  if (event.error) throw event.error;
  return { taskId: task.id, calendarPayload: event.value };
}, { connection });

worker.on('failed', (job, error) => process.stderr.write(`Reminder ${job?.id} failed: ${error.message}\n`));
process.on('SIGINT', async () => { await worker.close(); await db.$disconnect(); process.exit(0); });
