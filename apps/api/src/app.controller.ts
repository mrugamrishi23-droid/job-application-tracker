import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException,
  Param, Patch, Post, Query, Req, Res, UseGuards, UploadedFile, UseInterceptors
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync, existsSync, createReadStream, unlinkSync } from 'fs';
import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import { parse } from 'csv-parse/sync';
import { createEvent } from 'ics';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { PrismaService } from './prisma.service';
import { JwtGuard, RequestUser } from './auth';
import { Stage } from '@prisma/client';

type AuthRequest = Request & { user: RequestUser };
const stages = Object.values(Stage);
const safeUser = (u: any) => ({ id: u.id, email: u.email, name: u.name });

@Controller()
export class AppController {
  constructor(private db: PrismaService) {}

  private s3Client(): S3Client | null {
    if (!process.env.S3_ENDPOINT || !process.env.S3_BUCKET) return null;
    return new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION || 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY || 'minioadmin',
        secretAccessKey: process.env.S3_SECRET_KEY || 'minioadmin'
      }
    });
  }

  private async ensureBucket(client: S3Client, bucket: string) {
    try { await client.send(new HeadBucketCommand({ Bucket: bucket })); }
    catch { await client.send(new CreateBucketCommand({ Bucket: bucket })); }
  }

  private owner(req: AuthRequest) { return req.user.id; }
  private async ownedApp(id: string, userId: string) {
    const app = await this.db.application.findFirst({ where: { id, userId } });
    if (!app) throw new NotFoundException('Application not found');
    return app;
  }
  private async companyFor(name?: string, website?: string, location?: string) {
    if (!name?.trim()) return null;
    return this.db.company.upsert({
      where: { name: name.trim() },
      update: { website: website || undefined, location: location || undefined },
      create: { name: name.trim(), website, location }
    });
  }

  @Get('health') health() { return { status: 'ok' }; }

  @Post('auth/register')
  async register(@Body() body: any) {
    if (!body.email || !body.password || !body.name) throw new BadRequestException('name, email and password are required');
    if (String(body.password).length < 8) throw new BadRequestException('Password must contain at least 8 characters');
    const email = String(body.email).trim().toLowerCase();
    if (await this.db.user.findUnique({ where: { email } })) throw new BadRequestException('Email is already registered');
    const user = await this.db.user.create({ data: { email, name: String(body.name).trim(), password: await bcrypt.hash(body.password, 12) } });
    return safeUser(user);
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: any, @Res({ passthrough: true }) res: Response) {
    const user = await this.db.user.findUnique({ where: { email: String(body.email || '').toLowerCase() } });
    if (!user || !(await bcrypt.compare(String(body.password || ''), user.password))) throw new BadRequestException('Invalid email or password');
    const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET || 'development-secret', { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] });
    res.cookie('tracker_token', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 86400000, path: '/' });
    return { user: safeUser(user), token };
  }

  @UseGuards(JwtGuard)
  @Get('auth/me') me(@Req() req: AuthRequest) { return req.user; }

  @UseGuards(JwtGuard)
  @Post('auth/logout')
  logout(@Res({ passthrough: true }) res: Response) { res.clearCookie('tracker_token', { path: '/' }); return { ok: true }; }

  @UseGuards(JwtGuard)
  @Get('applications')
  async listApps(@Req() req: AuthRequest, @Query('q') q?: string, @Query('stage') stage?: string) {
    if (stage && !stages.includes(stage as Stage)) throw new BadRequestException('Invalid stage');
    return this.db.application.findMany({
      where: { userId: this.owner(req), ...(stage ? { stage: stage as Stage } : {}), ...(q ? { OR: [{ roleTitle: { contains: q, mode: 'insensitive' } }, { company: { name: { contains: q, mode: 'insensitive' } } }] } : {}) },
      include: { company: true, tasks: true, documents: true, notes: true }, orderBy: { updatedAt: 'desc' }
    });
  }

  @UseGuards(JwtGuard)
  @Post('applications')
  async createApp(@Req() req: AuthRequest, @Body() b: any) {
    if (!b.roleTitle?.trim()) throw new BadRequestException('roleTitle is required');
    const company = await this.companyFor(b.companyName, b.companyWebsite, b.location);
    return this.db.application.create({ data: {
      userId: this.owner(req), companyId: company?.id, roleTitle: b.roleTitle.trim(), location: b.location,
      source: b.source, url: b.url, salaryNote: b.salaryNote, jdText: b.jdText, statusNote: b.statusNote,
      stage: b.stage && stages.includes(b.stage) ? b.stage : Stage.SAVED, skills: Array.isArray(b.skills) ? b.skills : []
    }, include: { company: true, tasks: true, documents: true, notes: true } });
  }

  @UseGuards(JwtGuard)
  @Get('applications/:id')
  async getApp(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.ownedApp(id, this.owner(req));
    return this.db.application.findUnique({ where: { id }, include: { company: true, tasks: { orderBy: { dueAt: 'asc' } }, documents: true, notes: { orderBy: { createdAt: 'desc' } } } });
  }

  @UseGuards(JwtGuard)
  @Patch('applications/:id')
  async updateApp(@Req() req: AuthRequest, @Param('id') id: string, @Body() b: any) {
    await this.ownedApp(id, this.owner(req));
    const data: any = { ...b };
    delete data.companyName; delete data.companyWebsite;
    if (b.companyName !== undefined) {
      const c = await this.companyFor(b.companyName, b.companyWebsite, b.location);
      data.companyId = c?.id || null;
    }
    if (data.stage && !stages.includes(data.stage)) throw new BadRequestException('Invalid stage');
    return this.db.application.update({ where: { id }, data });
  }

  @UseGuards(JwtGuard)
  @Patch('applications/:id/stage')
  async moveStage(@Req() req: AuthRequest, @Param('id') id: string, @Body() b: any) {
    await this.ownedApp(id, this.owner(req));
    if (!stages.includes(b.stage)) throw new BadRequestException('Invalid stage');
    return this.db.application.update({ where: { id }, data: { stage: b.stage, statusNote: b.statusNote } });
  }

  @UseGuards(JwtGuard)
  @Delete('applications/:id')
  async deleteApp(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.ownedApp(id, this.owner(req));
    await this.db.application.delete({ where: { id } });
    return { ok: true };
  }

  @UseGuards(JwtGuard)
  @Post('applications/:id/extract-skills')
  async extractSkills(@Req() req: AuthRequest, @Param('id') id: string) {
    const app = await this.ownedApp(id, this.owner(req));
    if (!app.jdText) throw new BadRequestException('Add job description text first');
    const response = await fetch(`${process.env.NLP_URL || 'http://localhost:8000'}/keywords`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: app.jdText })
    });
    if (!response.ok) throw new BadRequestException('NLP service is unavailable');
    const result = await response.json() as { skills: string[] };
    return this.db.application.update({ where: { id }, data: { skills: result.skills } });
  }

  @UseGuards(JwtGuard)
  @Get('companies')
  companies(@Req() req: AuthRequest) {
    return this.db.company.findMany({ where: { applications: { some: { userId: this.owner(req) } } }, include: { contacts: { where: { userId: this.owner(req) } } }, orderBy: { name: 'asc' } });
  }

  @UseGuards(JwtGuard)
  @Post('companies')
  async createCompany(@Req() req: AuthRequest, @Body() b: any) {
    if (!b.name?.trim()) throw new BadRequestException('Company name is required');
    const company = await this.companyFor(b.name, b.website, b.location);
    return company;
  }

  @UseGuards(JwtGuard)
  @Patch('companies/:id')
  async updateCompany(@Req() req: AuthRequest, @Param('id') id: string, @Body() b: any) {
    const c = await this.db.company.findFirst({ where: { id, applications: { some: { userId: this.owner(req) } } } });
    if (!c) throw new NotFoundException('Company not found');
    return this.db.company.update({ where: { id }, data: { name: b.name, website: b.website, location: b.location, notes: b.notes } });
  }

  @UseGuards(JwtGuard)
  @Delete('companies/:id')
  async deleteCompany(@Req() req: AuthRequest, @Param('id') id: string) {
    const c = await this.db.company.findFirst({ where: { id, applications: { some: { userId: this.owner(req) } } } });
    if (!c) throw new NotFoundException('Company not found');
    await this.db.company.updateMany({ where: { id }, data: {} });
    return { ok: true, message: 'Company retained while linked applications exist' };
  }

  @UseGuards(JwtGuard)
  @Get('contacts')
  contacts(@Req() req: AuthRequest) { return this.db.contact.findMany({ where: { userId: this.owner(req) }, include: { company: true } }); }

  @UseGuards(JwtGuard)
  @Post('contacts')
  async createContact(@Req() req: AuthRequest, @Body() b: any) {
    if (!b.name?.trim()) throw new BadRequestException('Contact name is required');
    if (b.companyId) {
      const owned = await this.db.application.findFirst({ where: { userId: this.owner(req), companyId: b.companyId } });
      if (!owned) throw new NotFoundException('Company not found');
    }
    return this.db.contact.create({ data: { userId: this.owner(req), companyId: b.companyId, name: b.name, email: b.email, phone: b.phone, title: b.title, notes: b.notes } });
  }

  @UseGuards(JwtGuard)
  @Patch('contacts/:id')
  async updateContact(@Req() req: AuthRequest, @Param('id') id: string, @Body() b: any) {
    const c = await this.db.contact.findFirst({ where: { id, userId: this.owner(req) } });
    if (!c) throw new NotFoundException('Contact not found');
    return this.db.contact.update({ where: { id }, data: { name: b.name, email: b.email, phone: b.phone, title: b.title, notes: b.notes } });
  }

  @UseGuards(JwtGuard)
  @Delete('contacts/:id')
  async deleteContact(@Req() req: AuthRequest, @Param('id') id: string) {
    const c = await this.db.contact.findFirst({ where: { id, userId: this.owner(req) } });
    if (!c) throw new NotFoundException('Contact not found');
    await this.db.contact.delete({ where: { id } }); return { ok: true };
  }

  @UseGuards(JwtGuard)
  @Post('tasks')
  async createTask(@Req() req: AuthRequest, @Body() b: any) {
    await this.ownedApp(b.applicationId, this.owner(req));
    if (!b.title || !b.dueAt || Number.isNaN(Date.parse(b.dueAt))) throw new BadRequestException('title and valid dueAt are required');
    const task = await this.db.task.create({ data: { applicationId: b.applicationId, title: b.title, dueAt: new Date(b.dueAt) } });
    try {
      const { Queue } = await import('bullmq');
      const queue = new Queue('reminders', { connection: { url: process.env.REDIS_URL || 'redis://localhost:6379' } as any });
      const delay = Math.max(0, new Date(b.dueAt).getTime() - Date.now() - 30 * 60 * 1000);
      await queue.add('task-reminder', { taskId: task.id }, { delay, jobId: task.id });
      await queue.close();
    } catch { /* Task persistence remains available if Redis is temporarily offline. */ }
    return task;
  }

  @UseGuards(JwtGuard)
  @Patch('tasks/:id')
  async toggleTask(@Req() req: AuthRequest, @Param('id') id: string, @Body() b: any) {
    const t = await this.db.task.findFirst({ where: { id, application: { userId: this.owner(req) } } });
    if (!t) throw new NotFoundException('Task not found');
    return this.db.task.update({ where: { id }, data: { done: typeof b.done === 'boolean' ? b.done : !t.done } });
  }

  @UseGuards(JwtGuard)
  @Delete('tasks/:id')
  async deleteTask(@Req() req: AuthRequest, @Param('id') id: string) {
    const t = await this.db.task.findFirst({ where: { id, application: { userId: this.owner(req) } } });
    if (!t) throw new NotFoundException('Task not found');
    await this.db.task.delete({ where: { id } }); return { ok: true };
  }

  @UseGuards(JwtGuard)
  @Get('tasks/:id/ics')
  async taskIcs(@Req() req: AuthRequest, @Param('id') id: string, @Res() res: Response) {
    const t = await this.db.task.findFirst({ where: { id, application: { userId: this.owner(req) } }, include: { application: { include: { company: true } } } });
    if (!t) throw new NotFoundException('Task not found');
    const due = new Date(t.dueAt);
    const result = createEvent({ title: t.title, description: `Follow-up for ${t.application.roleTitle} at ${t.application.company?.name || 'company'}`, start: [due.getFullYear(), due.getMonth() + 1, due.getDate(), due.getHours(), due.getMinutes()], duration: { minutes: 30 } });
    if (result.error || !result.value) throw new BadRequestException('Could not create calendar event');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="task-${t.id}.ics"`);
    res.send(result.value);
  }

  @UseGuards(JwtGuard)
  @Post('docs/upload')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_req, _file, cb) => {
        const dir = join(process.cwd(), process.env.UPLOAD_DIR || 'uploads');
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${extname(file.originalname).toLowerCase()}`)
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg'];
      cb(allowed.includes(file.mimetype) ? null : new Error('Unsupported file type'), allowed.includes(file.mimetype));
    }
  }))
  async uploadDoc(@Req() req: AuthRequest, @UploadedFile() file: Express.Multer.File, @Body() b: any) {
    if (!file) throw new BadRequestException('A PDF, DOC, DOCX, PNG or JPG file is required');
    await this.ownedApp(b.applicationId, this.owner(req));
    let storedUrl = file.filename;
    const client = this.s3Client();
    if (client) {
      const bucket = process.env.S3_BUCKET as string;
      try {
        await this.ensureBucket(client, bucket);
        const key = `${b.applicationId}/${file.filename}`;
        await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: file.buffer, ContentType: file.mimetype }));
        storedUrl = `s3:${key}`;
        const localPath = join(process.cwd(), process.env.UPLOAD_DIR || 'uploads', file.filename);
        if (existsSync(localPath)) unlinkSync(localPath);
      } catch {
        storedUrl = file.filename;
      }
    }
    return this.db.document.create({ data: { applicationId: b.applicationId, kind: ['resume', 'cover', 'portfolio', 'other'].includes(b.kind) ? b.kind : 'other', filename: file.originalname, url: storedUrl } });
  }

  @UseGuards(JwtGuard)
  @Get('docs/:id/download')
  async downloadDoc(@Req() req: AuthRequest, @Param('id') id: string, @Res() res: Response) {
    const doc = await this.db.document.findFirst({ where: { id, application: { userId: this.owner(req) } } });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.url.startsWith('s3:')) {
      const client = this.s3Client();
      if (!client) throw new NotFoundException('Object storage is not configured');
      const object = await client.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: doc.url.slice(3) }));
      const bytes = await object.Body?.transformToByteArray();
      if (!bytes) throw new NotFoundException('File is missing from object storage');
      res.setHeader('Content-Type', object.ContentType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${doc.filename.replace(/["\\r\\n]/g, '')}"`);
      res.send(Buffer.from(bytes));
      return;
    }
    const path = join(process.cwd(), process.env.UPLOAD_DIR || 'uploads', doc.url);
    if (!existsSync(path)) throw new NotFoundException('File is missing from storage');
    res.download(path, doc.filename);
  }

  @UseGuards(JwtGuard)
  @Delete('docs/:id')
  async deleteDoc(@Req() req: AuthRequest, @Param('id') id: string) {
    const doc = await this.db.document.findFirst({ where: { id, application: { userId: this.owner(req) } } });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.url.startsWith('s3:')) {
      const client = this.s3Client();
      if (client) await client.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: doc.url.slice(3) }));
    } else {
      const path = join(process.cwd(), process.env.UPLOAD_DIR || 'uploads', doc.url);
      if (existsSync(path)) unlinkSync(path);
    }
    await this.db.document.delete({ where: { id } }); return { ok: true };
  }

  @UseGuards(JwtGuard)
  @Post('notes')
  async createNote(@Req() req: AuthRequest, @Body() b: any) {
    await this.ownedApp(b.applicationId, this.owner(req));
    if (!b.content?.trim()) throw new BadRequestException('Note content is required');
    return this.db.note.create({ data: { applicationId: b.applicationId, content: b.content.trim() } });
  }

  @UseGuards(JwtGuard)
  @Delete('notes/:id')
  async deleteNote(@Req() req: AuthRequest, @Param('id') id: string) {
    const n = await this.db.note.findFirst({ where: { id, application: { userId: this.owner(req) } } });
    if (!n) throw new NotFoundException('Note not found');
    await this.db.note.delete({ where: { id } }); return { ok: true };
  }

  @UseGuards(JwtGuard)
  @Post('import/csv')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async importCsv(@Req() req: AuthRequest, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('CSV file is required');
    const rows = parse(file.buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true });
    const required = ['company', 'roleTitle', 'url', 'stage', 'location', 'source'];
    if (!rows.length || required.some(k => !(k in rows[0]))) throw new BadRequestException(`CSV headers required: ${required.join(', ')}`);
    let imported = 0;
    for (const row of rows) {
      const stage = stages.includes(row.stage) ? row.stage as Stage : Stage.SAVED;
      const company = await this.companyFor(row.company, undefined, row.location);
      await this.db.application.create({ data: { userId: this.owner(req), companyId: company?.id, roleTitle: row.roleTitle, url: row.url || null, stage, location: row.location || null, source: row.source || null } });
      imported++;
    }
    return { imported };
  }

  @UseGuards(JwtGuard)
  @Post('import/quick-add')
  async quickAdd(@Req() req: AuthRequest, @Body() b: any) {
    const text = `${b.url || ''}\n${b.jdText || ''}`;
    const role = (text.match(/(?:role|position|job title)\s*[:\-]\s*([^\n,]+)/i) || text.match(/\b(Software Engineer|Frontend Developer|Backend Developer|Data Analyst|Product Manager|Full Stack Developer)\b/i));
    const companyName = (text.match(/(?:company|employer)\s*[:\-]\s*([^\n,]+)/i) || [])[1];
    const host = (() => { try { return b.url ? new URL(b.url).hostname.replace(/^www\./, '').split('.')[0] : null; } catch { return null; } })();
    const company = await this.companyFor(companyName || host || 'Unknown company');
    return this.db.application.create({ data: { userId: this.owner(req), companyId: company?.id, roleTitle: role?.[1]?.trim() || 'Job opportunity', url: b.url, jdText: b.jdText, stage: Stage.SAVED } });
  }

  @UseGuards(JwtGuard)
  @Get('reports/summary')
  async summary(@Req() req: AuthRequest) {
    const userId = this.owner(req);
    const grouped = await this.db.application.groupBy({ by: ['stage'], where: { userId }, _count: { _all: true } });
    const total = grouped.reduce((sum, g) => sum + g._count._all, 0);
    const responded = grouped.filter(g => ['OA', 'SCREEN', 'TECH', 'HM', 'OFFER', 'REJECT', 'ACCEPTED'].includes(g.stage)).reduce((s, g) => s + g._count._all, 0);
    const offers = grouped.filter(g => ['OFFER', 'ACCEPTED'].includes(g.stage)).reduce((s, g) => s + g._count._all, 0);
    const weekly = await this.db.$queryRaw<Array<{ week: Date; count: bigint }>>`
      SELECT date_trunc('week', "createdAt") AS week, COUNT(*)::bigint AS count
      FROM "Application"
      WHERE "userId" = ${userId} AND "createdAt" >= NOW() - INTERVAL '8 weeks'
      GROUP BY date_trunc('week', "createdAt")
      ORDER BY week ASC
    `;
    const weekMap = new Map(weekly.map(w => [new Date(w.week).toISOString().slice(0, 10), Number(w.count)]));
    const applicationsPerWeek = Array.from({ length: 8 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (7 * (7 - i))); d.setHours(0, 0, 0, 0);
      const monday = new Date(d); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      const key = monday.toISOString().slice(0, 10);
      return { week: key, count: weekMap.get(key) || 0 };
    });
    return { total, responseRate: total ? Math.round(responded / total * 100) : 0, offerRate: total ? Math.round(offers / total * 100) : 0, funnel: stages.map(stage => ({ stage, count: grouped.find(g => g.stage === stage)?._count._all || 0 })), applicationsPerWeek };
  }
}

