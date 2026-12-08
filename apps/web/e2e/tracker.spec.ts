import { test, expect } from '@playwright/test';

test('login, add an application, move stage and add a task', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL || 'demo@example.com');
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD || 'Demo12345!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Application pipeline' })).toBeVisible();
  await page.getByRole('button', { name: 'Add application' }).click();
  await page.getByPlaceholder('Role title').fill('Playwright Test Engineer');
  await page.getByPlaceholder('Company').fill('Browser Test Co');
  await page.getByRole('button', { name: 'Save application' }).click();
  const card = page.locator('article').filter({ hasText: 'Playwright Test Engineer' });
  await expect(card).toBeVisible();
  await card.getByLabel('Move Playwright Test Engineer').selectOption('APPLIED');
  await card.getByText('Details').click();
  await page.getByPlaceholder('Follow-up task').fill('Send recruiter follow-up');
  await page.locator('input[type="datetime-local"]').fill('2027-01-15T10:00');
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(page.getByText('Send recruiter follow-up')).toBeVisible();
});
