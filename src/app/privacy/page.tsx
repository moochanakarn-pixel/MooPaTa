import Link from "next/link";

export const metadata = { title: "นโยบายความเป็นส่วนตัว — MooPaTa" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-neutral-300">
      <Link href="/" className="mb-8 inline-block text-sm text-neutral-500 hover:text-neutral-300">
        ← กลับหน้าแรก
      </Link>
      {/* No explicit text color below (`text-white` was a dark-theme
          leftover never ported when the app flipped to this light cream
          theme — body sets `text-neutral-100`, near-white body's base
          class, which rendered unreadably light-on-light here; found by
          grep while fixing the brand-orange contrast, not by the earlier
          axe-core crawl, since that only covered authenticated dashboard
          pages, not these static ones) — headings elsewhere in the app
          (e.g. achievements/page.tsx's <h1>) rely on the same inherited
          body text color instead of overriding it. */}
      <h1 className="mb-2 text-2xl font-bold">นโยบายความเป็นส่วนตัว</h1>
      <p className="mb-8 text-sm text-neutral-500">ปรับปรุงล่าสุด: 2026</p>

      <div className="space-y-6 text-sm leading-relaxed">
        <section>
          <h2 className="mb-2 font-semibold">ข้อมูลที่เก็บ</h2>
          <p>เมื่อสมัครใช้งาน MooPaTa เราจะเก็บข้อมูลต่อไปนี้:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-400">
            <li>
              ชื่อและรูปโปรไฟล์ — จากบัญชี Google ของคุณ (ถ้าเข้าสู่ระบบด้วย Google) หรือที่คุณตั้งเองในหน้าตั้งค่า
            </li>
            <li>อีเมล/รหัสผ่านที่คุณตั้งไว้ (รหัสผ่านเข้ารหัสแบบ hash ไม่เก็บเป็นข้อความธรรมดา)</li>
            <li>
              ข้อมูล activity ที่คุณบันทึกเอง เช่น ระยะทาง เวลา อัตราการเต้นหัวใจ ท่าออกกำลังกาย
              รวมถึงข้อมูลอาหาร น้ำ น้ำหนัก และอาหารเสริมที่คุณบันทึก
            </li>
            <li>
              Access token / refresh token ของผู้ให้บริการ OAuth ที่คุณเชื่อมต่อ (เข้ารหัสด้วย AES-256-GCM ก่อนเก็บ ไม่เก็บเป็นข้อความธรรมดา)
            </li>
          </ul>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">การใช้ข้อมูล</h2>
          <p className="text-neutral-400">
            ข้อมูลถูกใช้เพื่อแสดงผล dashboard, สถิติ และรายละเอียด activity ของคุณเองภายในแอพเท่านั้น
            เราไม่ขาย ไม่แชร์ หรือใช้ข้อมูลของคุณเพื่อโฆษณา และไม่ส่งต่อให้บุคคลที่สามใดๆ
            นอกเหนือจากการเรียก API ของผู้ให้บริการ OAuth ที่คุณเลือกเชื่อมต่อเอง (Google) ซึ่งจำเป็นต่อการเข้าสู่ระบบ
          </p>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">การเก็บรักษาและความปลอดภัย</h2>
          <p className="text-neutral-400">
            ข้อมูลถูกเก็บในฐานข้อมูลของผู้ดูแลระบบแอพนี้จนกว่าคุณจะลบบัญชี Token/รหัสผ่านทุกตัวเข้ารหัสไว้ที่ฐานข้อมูล
            แต่โปรดทราบว่านี่คือโปรเจกต์ส่วนบุคคล ไม่ได้ผ่านการตรวจสอบความปลอดภัยระดับองค์กร
          </p>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">สิทธิ์ของคุณ</h2>
          <p className="text-neutral-400">
            คุณสามารถลบบัญชีพร้อมข้อมูลทั้งหมดได้ทุกเมื่อจากหน้า{" "}
            <Link href="/dashboard/settings" className="text-orange-400 hover:underline">
              ตั้งค่า
            </Link>{" "}
            การลบบัญชีจะลบข้อมูล activity ทั้งหมดถาวรและกู้คืนไม่ได้
          </p>
        </section>
      </div>
    </main>
  );
}
