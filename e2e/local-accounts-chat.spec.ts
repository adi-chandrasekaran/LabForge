import { COLLABORATION_ENABLED } from "../src/app/collaboration";
import { expect, test } from '@playwright/test'

test.skip(!COLLABORATION_ENABLED, "Collaboration is dormant in individual notebooks");

test('two signed-in accounts exchange messages on one server', async ({ page, browser }) => {
  test.skip(process.env.NMR_LAB_AUTH_BACKEND !== 'local', 'Run separately with NMR_LAB_AUTH_BACKEND=local')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Set up your lab account' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Your name' }).fill('Lab Owner')
  await page.getByRole('textbox', { name: 'Email' }).fill('owner@example.test')
  await page.getByLabel('Password').fill('strong-owner-passphrase')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('link', { name: 'TEAMS & CHATS' })).toBeVisible()
  await page.getByRole('link', { name: 'TEAMS & CHATS' }).click()
  await page.getByRole('button', { name: 'ADD' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Student One')
  await dialog.getByRole('textbox', { name: 'Email' }).fill('student@example.test')
  await dialog.getByLabel('Initial password').fill('strong-member-passphrase')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Student One')).toBeVisible()
  await page.locator('[data-testid="channel-channel-general"]').click()
  const memberContext = await browser.newContext()
  try {
    const memberPage = await memberContext.newPage()
    await memberPage.goto('/')
    await expect(memberPage.getByRole('heading', { name: 'Sign in to LabForge' })).toBeVisible()
    await memberPage.getByRole('textbox', { name: 'Email' }).fill('student@example.test')
    await memberPage.getByLabel('Password').fill('strong-member-passphrase')
    await memberPage.getByRole('button', { name: 'Sign in' }).click()
    await memberPage.getByRole('link', { name: 'TEAMS & CHATS' }).click()
    await memberPage.locator('[data-testid="channel-channel-general"]').click()
    await memberPage.getByTestId('chat-message-body').fill('A message from the student account')
    await memberPage.getByTestId('chat-send-message').click()
    await expect(memberPage.getByText('A message from the student account')).toBeVisible()
    await expect(page.getByText('A message from the student account')).toBeVisible({ timeout: 10000 })
    await expect(page.getByText('Student One').last()).toBeVisible()
    await memberPage.getByRole('button', { name: 'Edit message from Student One' }).click()
    await memberPage.getByRole('dialog').getByRole('textbox', { name: 'Message' }).fill('A corrected message from the student account')
    await memberPage.getByRole('dialog').getByRole('button', { name: 'Save message' }).click()
    await expect(page.getByText('A corrected message from the student account')).toBeVisible({ timeout: 10000 })
  } finally { await memberContext.close() }
})
