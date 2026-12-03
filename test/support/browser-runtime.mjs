// Local environments can use their installed Chromium. CI uses Playwright's pinned build.
import { chromium } from 'playwright';
const executablePath = process.env.ORBIT_CHROMIUM_EXECUTABLE;
if (executablePath) {
  const launch = chromium.launch.bind(chromium);
  const persistent = chromium.launchPersistentContext.bind(chromium);
  chromium.launch = options => launch({ ...options, executablePath });
  chromium.launchPersistentContext = (directory, options) => persistent(directory, { ...options, executablePath });
}
