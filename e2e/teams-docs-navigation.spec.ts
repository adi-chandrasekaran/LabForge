import { expect, test } from '@playwright/test'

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
