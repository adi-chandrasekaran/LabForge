import { COLLABORATION_ENABLED } from "../src/app/collaboration";
import { expect, test } from '@playwright/test'

test.skip(!COLLABORATION_ENABLED, "Collaboration is dormant in individual notebooks");

test('Teams is a live tab and Docs explains current features', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'TEAMS & CHATS' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI MODEL' })).toHaveCount(0)
  await page.getByRole('link', { name: 'TEAMS & CHATS' }).click()
  await expect(page.getByRole('heading', { name: 'Teams & Chats' })).toBeVisible()
  await expect(page.getByText('LAB MEMBERS')).toBeVisible()
  await page.getByRole('link', { name: 'DOCS' }).click()
  await expect(page.getByRole('heading', { name: 'Documentation' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search guides' }).fill('Teams')
  await expect(page.getByRole('button', { name: 'Teams And Chat' })).toBeVisible()
  await page.getByRole('button', { name: 'Teams And Chat' }).click()
  await expect(page.getByText('Set up accounts')).toBeVisible()
})

test('older backend reports a restart without hiding Teams or Profile data', async ({ page }) => {
  await page.route('**/api/v1/auth/status', route => route.fulfill({ status: 404, body: '{"detail":"Not Found"}', contentType: 'application/json' }))
  await page.goto('/teams')
  await expect(page.getByRole('heading', { name: 'Teams & Chats' })).toBeVisible()
  await expect(page.getByText('general')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('older LabForge version')
  await page.goto('/profile')
  await expect(page.getByText('Chen, Y.').last()).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('older LabForge version')
})
