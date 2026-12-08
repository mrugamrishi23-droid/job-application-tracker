import { PrismaClient, Stage } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
async function main() {
  const email = process.env.DEMO_EMAIL || 'demo@example.com';
  const password = process.env.DEMO_PASSWORD || 'Demo12345!';
  const user = await prisma.user.upsert({
    where: { email },
    update: { name: 'Demo User', password: await bcrypt.hash(password, 12) },
    create: { email, name: 'Demo User', password: await bcrypt.hash(password, 12) }
  });
  const samples = [
    { company: 'Atlassian', roleTitle: 'Graduate Software Engineer', stage: Stage.APPLIED, location: 'Hyderabad', source: 'Company careers', skills: ['Java', 'Python', 'SQL'] },
    { company: 'Microsoft', roleTitle: 'Software Engineer Intern', stage: Stage.OA, location: 'India', source: 'Careers portal', skills: ['C++', 'Data Structures', 'Algorithms'] },
    { company: 'ServiceNow', roleTitle: 'Associate Software Engineer', stage: Stage.SCREEN, location: 'Hyderabad', source: 'Referral', skills: ['JavaScript', 'React', 'REST API'] },
    { company: 'Amazon', roleTitle: 'SDE Intern', stage: Stage.SAVED, location: 'Bengaluru', source: 'LinkedIn', skills: ['Java', 'AWS', 'Problem Solving'] },
    { company: 'Adobe', roleTitle: 'Frontend Engineer Intern', stage: Stage.TECH, location: 'Noida', source: 'Company careers', skills: ['React', 'TypeScript', 'CSS'] }
  ];
  for (const sample of samples) {
    const company = await prisma.company.upsert({ where: { name: sample.company }, update: {}, create: { name: sample.company, location: sample.location } });
    const existing = await prisma.application.findFirst({ where: { userId: user.id, roleTitle: sample.roleTitle, companyId: company.id } });
    if (!existing) {
      const application = await prisma.application.create({ data: { userId: user.id, companyId: company.id, roleTitle: sample.roleTitle, stage: sample.stage, location: sample.location, source: sample.source, skills: sample.skills, jdText: `${sample.roleTitle}. Skills: ${sample.skills.join(', ')}. Strong communication and problem solving.` } });
      await prisma.task.create({ data: { applicationId: application.id, title: 'Review job description and prepare examples', dueAt: new Date(Date.now() + 3 * 86400000) } });
    }
  }
  process.stdout.write(`Seeded ${email}\n`);
}
main().finally(() => prisma.$disconnect());
