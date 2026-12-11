// 녹화용 브라우저 프로필 준비: 사용자가 직접 초대 코드를 넣고 동의하면 창을 닫는다.
import { chromium } from "playwright";

const DIR = import.meta.dirname.replaceAll("\\", "/");
const PROFILE = DIR + "/profile";
const URL = "https://docdall-web.vercel.app/";

const ctx = await chromium.launchPersistentContext(PROFILE, {
  headless: false,
  viewport: { width: 1280, height: 800 },
  locale: "ko-KR",
});
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto(URL);
console.log("동의 창에서 초대 코드를 입력하고 '동의하고 시작하기'를 눌러 주세요.");
await page.waitForFunction(
  () => localStorage.getItem("docdall-consent") && localStorage.getItem("docdall-invite"),
  undefined,
  { timeout: 15 * 60 * 1000, polling: 1000 },
);
console.log("동의와 초대 코드 저장 확인. 창을 닫습니다.");
await page.waitForTimeout(1500);
await ctx.close();
