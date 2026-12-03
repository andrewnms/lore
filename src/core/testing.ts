import { setPlatform } from '../platform'
import { testPlatform, type TestOptions, type TestPlatform } from '../platform/test'
import { addBrand, type Brand } from './brands'
import { migrate } from './db'

export async function startTest(options: TestOptions = {}): Promise<TestPlatform> {
  const fake = testPlatform(options)
  setPlatform(fake)
  await migrate()
  return fake
}

export async function startTestWithBrand(options: TestOptions = {}): Promise<{ fake: TestPlatform; brand: Brand }> {
  const fake = await startTest(options)
  const brand = await addBrand({ name: 'Team Brain', url: 'https://team-brain.com' })
  return { fake, brand }
}
