# Pokladna EET 2.0 – L-Shop Tour (WITCH ADVISOR s.r.o.)

Pokladna cho văn phòng du lịch: bán dịch vụ, cọc / trả nốt, gửi tržba lên **EET 2.0**
(zákon č. 180/2026 Sb., rozhraní v4.1), in hoá đơn 58 mm / 80 mm / A4, PDF, CSV cho kế toán.
Chỉ nhân viên đăng nhập mới dùng được. Giao diện tiếng Séc / tiếng Việt, hoá đơn luôn bằng tiếng Séc.

*Webová pokladna pro cestovní kancelář. Přístup jen pro zaměstnance. EET 2.0, záloha/doplatek,
tisk 58/80 mm/A4, PDF, CSV (středník, UTF-8 / Windows-1250).*

## Cấu trúc

| Phần | Công nghệ | Ghi chú |
|---|---|---|
| Giao diện | React 19, Vite, TanStack Router, Tailwind 4, lucide-react | chạy trên GitHub Pages (file tĩnh) |
| Cơ sở dữ liệu + đăng nhập | Supabase (PostgreSQL, RLS, Auth) | `supabase/migrations/` |
| Gửi EET | Supabase Edge Functions (Deno) + node-forge + WebCrypto | `supabase/functions/` |

- Chứng chỉ `.p12` và mật khẩu **chỉ nằm trong Secrets của Supabase**, không bao giờ xuống trình duyệt.
- Hoá đơn đã xuất **không sửa, không xoá được** (kể cả qua API) – chỉ hoàn tiền bằng storno.
- Số hoá đơn liên tục theo năm (giờ Praha): `2027-000001`. Chế độ thử dùng dãy riêng `TEST-2027-000001`.
- Mỗi hoá đơn nhớ nó thuộc **Thử** hay **Thật**; không bao giờ gửi hoá đơn thử lên hệ thống thật.
- Thông tin công ty/chi nhánh được chụp lại lúc bán → in lại vẫn đúng như lúc bán.

## Màn hình

- `/auth` – đăng nhập (không có đăng ký công khai).
- `/pokladna` – nút dịch vụ nhanh, mục tự nhập, khách hàng + mã đặt chỗ, **Trả đủ / Cọc / Trả nốt**,
  5 cách trả (tiền mặt, thẻ, QR → có EET; chuyển khoản, cổng thanh toán → không EET), tiền khách đưa.
- `/uctenka/:id` – hoá đơn, gửi EET, in 58/80/A4, tải PDF, gửi e-mail, storno, **kiểm tra kết nối EET**.
- `/prehled` – danh sách, lọc theo ngày / cách trả / trạng thái EET, thống kê, gửi các tržba đang chờ, xuất CSV.
- `/nastaveni` – công ty, chi nhánh, dịch vụ, EET & in, nhân viên (chỉ admin sửa).

## Những điểm khác so với yêu cầu ban đầu (đã cân nhắc kỹ)

1. **Cọc và trả nốt KHÔNG dùng `urceno_cerp_zuct` / `cerp_zuct`.** Tài liệu chính thức
   „EET_popis_polozek_datove_zpravy.pdf“ (v1.0, 5.10.2026) ghi rõ hai trường này chỉ dùng cho
   ví điện tử / thẻ nạp tiền trong „omezená síť“ (kap. 13–14). Với cọc và trả nốt, tài liệu có đúng ví dụ
   „Záloha a doplatek“ (trang 29–30): **mỗi lần trả là một tržba riêng, chỉ ghi `celk_trzba`**, không liên kết.
   Cọc trả bằng chuyển khoản thì không ghi EET, chỉ ghi phần trả tại quầy. App làm đúng như vậy và
   vẫn tự cộng các lần đã trả theo mã đặt chỗ (kể cả chuyển khoản) để in „Đã trả trước / Còn lại“.
2. **Gửi EET ngay sau khi xuất hoá đơn, không chặn quầy.** Spec 2 muốn bấm gửi tay; nhưng luật yêu cầu
   gửi lúc bán (chậm chỉ khi lỗi, tối đa 48 giờ). Nên app: xuất hoá đơn → mở hoá đơn ngay → gửi **1 lần**
   ở nền. Lỗi thì hoá đơn ghi „Tržba bude zaevidována dodatečně“ và có nút „Odeslat do EET“.
   Không có cron, không tự gửi lại trên server. Trang Doanh thu cảnh báo tržba chưa gửi và gửi hàng loạt.
3. **Mã PIN → đăng nhập + tự đăng xuất khi không dùng** (cài số phút ở Nastavení → EET a tisk).
4. **Mất Internet hoàn toàn thì không xuất được hoá đơn** (dữ liệu nằm trên server, khác app nền lưu trong
   trình duyệt). Nếu chỉ hệ thống EET lỗi thì vẫn bán bình thường, gửi sau. Nên có 4G dự phòng.
5. **GitHub Pages dùng nguồn „GitHub Actions“** chứ không phải „main / root“, vì app React cần build.
   Workflow `.github/workflows/pages.yml` tự build mỗi lần đẩy code.
6. Trường `eet_bkp` vẫn có trong bảng nhưng luôn trống: EET 2.0 không dùng BKP/PKP, chỉ có mã POK.

## Cài đặt (làm 1 lần)

### 1. Supabase
1. Tạo project trên <https://supabase.com> (vùng **Central EU – Frankfurt**).
2. **SQL Editor** → dán toàn bộ file `supabase/migrations/20261214000000_init.sql` → **Run**.
   (Chạy lại nhiều lần không sao: chỉ điền thông tin công ty còn trống, không ghi đè.)
3. **Authentication → Sign In / Providers**: tắt **Allow new users to sign up**.
4. **Authentication → Users → Add user**: tạo tài khoản admin đầu tiên (tích *Auto Confirm User*), rồi ở SQL Editor:
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'EMAIL-ADMIN-CỦA-BẠN';
   ```
   Các nhân viên khác: admin tự tạo trong app, mục **Nastavení → Uživatelé**.
5. Cài 3 edge function. **Cách dễ (chỉ dùng trình duyệt):** Supabase → **Edge Functions → Deploy a new function →
   Via Editor**, đặt tên đúng `eet-send` / `eet-diagnostics` / `admin-users`, xoá code mẫu, dán toàn bộ file tương ứng
   trong thư mục `supabase/dashboard/` → **Deploy**. (Các file này được tạo bằng `node scripts/bundle-functions.mjs`.)
   **Hoặc** bằng dòng lệnh (cần Node 22 trên máy tính):
   ```bash
   npx supabase login
   ```
   ```bash
   npx supabase link --project-ref MÃ-PROJECT
   ```
   ```bash
   npx supabase functions deploy eet-send eet-diagnostics admin-users
   ```

### 2. Chứng chỉ EET (Secrets – không bao giờ để trong code)
Supabase → **Edge Functions → Secrets** (hoặc `npx supabase secrets set ...`):

| Tên | Giá trị |
|---|---|
| `EET_CERT_P12_BASE64` | file `.p12` THẬT, mã hoá base64 |
| `EET_CERT_PASSWORD` | mật khẩu của file đó |
| `EET_PG_CERT_P12_BASE64` | chứng chỉ THỬ (vd `CA_EET-Playground-CZ00000019.p12` trong `CAEET_Playground_2026_v1.zip`) |
| `EET_PG_CERT_PASSWORD` | mật khẩu trong file `password_pokladni_cert_playground.txt` kèm zip |

Đổi file sang base64 — Windows PowerShell:
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\duong-dan\pokladna.p12")) | Set-Clipboard
```
macOS / Linux:
```bash
base64 -i pokladna.p12 | tr -d '\n'
```
Ở chế độ Thử, app tự gửi với DIČ của chứng chỉ thử (Playground không nhận DIČ khác). Ở chế độ Thật,
DIČ công ty (CZ07068999) phải trùng DIČ trong chứng chỉ, nếu không app báo lỗi và không gửi.

### 3. Kết nối giao diện với Supabase
Sửa file `public/config.js` (sửa ngay trên GitHub cũng được): điền **Project URL** và khoá **anon public**
(Supabase → Project Settings → API). Khoá anon là công khai, được phép để ở đây.
**Không bao giờ** dán khoá `service_role` hay chứng chỉ vào file này.

### 4. GitHub Pages
Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**. Mỗi lần đẩy lên `main`,
app tự build và đăng tại `https://<tên-github>.github.io/pokladna-eet-cestovky/`.
Sau đó vào Supabase → **Authentication → URL Configuration**, đặt *Site URL* là địa chỉ đó.

### 5. Trước khi chạy thật
1. Chạy ở chế độ **Testovací (Playground)**: bán, cọc, trả nốt, storno, thử nút „Diagnostika“.
2. Nastavení → **EET a tisk → Ostrý provoz** (chỉ admin; app hỏi xác nhận).
3. In thử: lần đầu trong hộp thoại in của Chrome chọn máy in hoá đơn, **Lề = Không**, tắt *Đầu trang và chân trang*.

## Việc anh/chị phải tự làm

- [ ] **DIS+**: kích hoạt EET, tạo **evidenční jednotka** cho chi nhánh Libušská. App đã điền sẵn **256134**
      theo thông tin anh/chị gửi — hãy kiểm tra lại đúng số trong DIS+ (không phải IČP 10 số).
- [ ] **Chứng chỉ pokladna** (.p12) từ cổng CA EET (sau khi có evidenční jednotka), lưu mật khẩu, đưa vào Secrets.
      Chứng chỉ hạn 1 năm – mục Diagnostika báo số ngày còn lại.
- [ ] **Hỏi kế toán** các câu trong [docs/DPH.md](docs/DPH.md) — chỉ cần nếu công ty sắp đăng ký DPH.
- [ ] Hỏi kế toán: thanh toán **QR tại văn phòng** có phải ghi EET không (app đang ghi EET cho QR theo yêu cầu).
- [ ] Nếu cần: điền **IČP** của provozovna (Nastavení → Provozovny) – chỉ để tham khảo, không gửi EET.
- [ ] Kiểm tra dòng đăng ký thương mại và thông tin liên hệ trên hoá đơn mẫu.

## Kiểm tra đã làm (Playground thật, chứng chỉ thử CZ00000019)

`npm run test:eet` (lõi EET) và `scripts/local/e2e.cjs` (trình duyệt thật, 26 bước) — tất cả đạt:
kiểm tra (overeni, mã 0), bán, cọc, chuyển khoản không gửi, trả nốt tự tính số còn lại, storno âm tiền,
mất kết nối EET → gửi lại (`prvni_zaslani=false`), chặn bấm 2 lần, chặn tiền đưa thiếu, nhập IČP vào ô
mã EET bị báo lỗi, phân quyền (nhân viên không sửa được cài đặt / hoá đơn qua API), PDF và bản in 58/80 mm
mỗi hoá đơn đúng 1 trang, CSV, tạo tài khoản, tiếng Việt.

Chạy thử trên máy (không cần Docker; cần PostgreSQL 16 và file `postgrest`): xem `scripts/local/start.sh`.

## Giấy phép thư viện
node-forge (BSD-3-Clause), font DejaVu Sans Mono (`public/fonts/LICENSE-DejaVu.txt`), pdf-lib (MIT).
