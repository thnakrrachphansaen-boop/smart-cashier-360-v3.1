# SMART CASHIER 360 — สร้างแอป Android APK

ชุดนี้เพิ่มระบบห่อเว็บแอปต้นฉบับด้วย Capacitor และ GitHub Actions เพื่อให้ GitHub สร้างไฟล์ APK ให้อัตโนมัติ โดยคง UI และโค้ด React เดิมไว้

## สร้าง APK ผ่าน GitHub (ไม่ต้องติดตั้ง Android Studio บนมือถือ)

1. แตกไฟล์ ZIP นี้
2. สร้าง GitHub repository ใหม่ หรือใช้ repository ที่ต้องการ
3. อัปโหลดไฟล์และโฟลเดอร์ทั้งหมดในชุดนี้เข้า repository โดยให้ `.github/workflows/build-android-apk.yml` อยู่ในตำแหน่งเดิม
4. เปิดแท็บ **Actions** ของ repository
5. เลือก **Build SMART CASHIER 360 APK** แล้วกด **Run workflow** (หรือรอให้ workflow ทำงานหลัง push)
6. รอให้สถานะเป็นสีเขียว แล้วเปิดรายการ workflow run ล่าสุด
7. ดาวน์โหลด Artifact ชื่อ **SMART-CASHIER-360-debug-apk**
8. แตกไฟล์ artifact จะได้ `app-debug.apk` นำไปติดตั้งบน Samsung ได้

## รายละเอียด

- Application ID: `com.thanakorn.smartcashier360`
- ชื่อแอป: `SMART CASHIER 360`
- เว็บแอปถูก build จาก `src/` เดิมไปยัง `dist/` แล้วบรรจุใน Android app ผ่าน Capacitor
- APK ที่สร้างด้วย workflow นี้เป็น **debug APK** สำหรับติดตั้งและทดสอบ ไม่ใช่ไฟล์ signed release สำหรับ Play Store
- ข้อมูลแอปเดิมเก็บใน localStorage/IndexedDB ตามโค้ดต้นฉบับ การถอนการติดตั้งหรือล้างข้อมูลแอปอาจทำให้ข้อมูลในเครื่องหาย ควรสำรองข้อมูลก่อน

## หมายเหตุ

ไฟล์ APK ยังไม่ได้ถูกคอมไพล์ในชุด ZIP นี้ เพราะเครื่องมือปัจจุบันไม่มี Android SDK/Gradle และไม่สามารถติดตั้ง dependency จาก npm ได้ครบ การ build จริงจะทำใน GitHub Actions ซึ่งติดตั้งเครื่องมือ Android ให้ใน runner
