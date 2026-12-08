# 🔔 Quiz Buzzer Pro — Cuộc Thi “NHÌN LẠI KINH TẾ 2026” (Vòng 2: Game On)

Hệ thống chuông bấm thời gian thực (**Real-time Quiz Buzzer**) và **OBS Broadcast Overlay trong suốt 1920×1080**, được tối ưu hóa riêng theo thể lệ chính thức của **Vòng 2: Game On** (4 đội thi, 2 phần thi chính).

---

## 🎯 Các tính năng chuẩn hóa theo Thể Lệ “NHÌN LẠI KINH TẾ 2026”

### 1. Phần 1: INSIGHT CHECK (Mảnh ghép — 9 ô: 8 thường + 1 trung tâm đặc biệt)
- **Mở chuông 15 giây (`[Space]`):** Cho phép 4 đội bấm bất cứ lúc nào (kể cả khi MC chưa đọc hết câu hỏi hoặc video chưa chạy hết → hệ thống lập tức khóa các chuông khác để MC tạm dừng).
- **Chấm 1 nút tự động:**
  - **Đúng (`+10đ & Mở ô`):** Tự cộng `+10 điểm`, đánh dấu lật mảnh ghép đang chọn, tự gán quyền chọn ô tiếp theo cho đội vừa trả lời đúng.
  - **Sai (`Khóa đội → Cướp 10s`):** Khóa cứng đội trả lời sai trong câu này (không thể bấm lại). Chờ MC nói dứt câu hiệu lệnh rồi bấm **`[Space]`** để mở chuông **10 giây** cho các đội còn lại (đội nào bấm sớm trước hiệu lệnh bị phạt khóa 2 giây).
- **Nút riêng “🖼️ ĐOÁN BỨC TRANH CHỦ ĐỀ” trên điện thoại thí sinh:**
  - Các đội chưa bị loại có thể bấm bất cứ lúc nào khi không có đội khác đang trả lời.
  - Hệ thống lập tức phát hiệu ứng đặc biệt + tự chạy đồng hồ **10 giây** đưa ra 1 đáp án duy nhất.
  - Tự động tính đúng thang thưởng theo số mảnh ghép đã lật:
    - Mở **1–3 mảnh:** `+70 điểm`
    - Mở **4–6 mảnh:** `+50 điểm`
    - Mở **7–8 mảnh:** `+30 điểm`
    - Mở **hết 9 mảnh:** `+15 điểm`
  - **Đoán sai:** Tự động khóa cứng đội đó khỏi toàn bộ **Phần 1** (`Dừng Phần 1` — có nút *Khôi phục* trên Host phòng trường hợp BTC bấm nhầm).
- **Nút “🎲 Bốc thăm chọn mảnh”:** Dùng cho lượt đầu tiên hoặc khi cả 4 đội đều không trả lời đúng.

### 2. Phần 2: HEAD TO FINISH (Về đích — Gói 40 / 60 / 80)
- **Thiết lập nhanh theo từng đội chính:** Chọn 1 trong 4 đội thi chính, chọn gói câu hỏi:
  - **Gói 40:** `10 - 20 - 10`
  - **Gói 60:** `20 - 20 - 20`
  - **Gói 80:** `20 - 30 - 30`
- **Quyền “⭐ Ngôi sao hy vọng”:** Mỗi đội chỉ được dùng **duy nhất 1 lần** trong suốt Phần 2 (hệ thống tự chặn dùng lần 2), hiển thị hiệu ứng Ngôi sao hy vọng trên OBS & điện thoại đội thi:
  - Đúng: tự động **nhân đôi (+200%)** điểm câu hỏi.
  - Sai / Hết giờ: tự động **trừ 100%** điểm gốc câu hỏi.
- **Luồng 15s Đội chính → 5s Cướp quyền (3 đội còn lại):**
  1. Bấm **Bắt đầu 15s (Đội chính)** — điện thoại đội chính hiện giao diện *Đội thi chính*, chuông 3 đội kia đang khóa.
  2. Nếu Đội chính trả lời **Sai / Hết giờ** → bấm **Chính SAI → Cướp 5s**.
  3. Chờ MC nói dứt hiệu lệnh → nhấn **`[Space]`** mở chuông **5 giây** (chỉ 3 đội còn lại được bấm; Đội chính tự động bị khóa).
  4. Chấm đội cướp quyền 1 nút: **Cướp Đúng (`+100%` điểm gốc)** hoặc **Cướp Sai (`-50%` điểm gốc)**.

---

## 🎥 Hướng Dẫn Ghép Vào Nền Tảng Trình Chiếu OBS Studio

Hệ thống cung cấp riêng đường dẫn **`/obs`** có **nền trong suốt 100% (`transparent`)** để đè trực tiếp lên Slide PowerPoint, Canva, Video câu hỏi hoặc Camera sân khấu trong OBS mà không che mất nội dung phía sau!

### Bước 1: Mở hệ thống & lấy link OBS
1. Chạy **`CHAY_ONLINE_4G.bat`** (nếu thí sinh dùng 4G hoặc Wi-Fi trường học) hoặc **`CHAY_CHUONG.bat`** (nếu chạy mạng Wi-Fi nội bộ).
2. Trên trang **Điều khiển Host (`/host`)**, nhìn sang cột phải mục **“Trình Chiếu OBS Studio (1920×1080)”** và bấm **Copy** đường dẫn phù hợp:
   - **Đầy đủ (Khuyên dùng):** `/obs?room=MÃ_PHÒNG` *(gồm Thanh điểm 4 đội phía dưới + Nhãn vòng & Đồng hồ đếm ngược góc trên + Popup bấm chuông ở giữa — tự động ẩn sạch khi không có chuông để lộ Slide/Video!)*
   - **Chỉ Popup bấm chuông & Đồng hồ:** `/obs?room=MÃ_PHÒNG&mode=popup` *(nếu bạn đã thiết kế bảng điểm riêng trong OBS)*
   - **Chỉ Thanh điểm 4 đội:** `/obs?room=MÃ_PHÒNG&mode=scoreboard`
   - **Phông xanh lá (Chroma Key):** `/obs?room=MÃ_PHÒNG&chroma=green` *(dùng nếu cần lọc phông xanh)*

> 💡 **Mẹo tối ưu độ trễ 0ms cho OBS:** Nếu OBS Studio cài đặt trên **cùng 1 Laptop** chạy file `CHAY_ONLINE_4G.bat`, bạn có thể dán `http://localhost:3001/obs?room=MÃ_PHÒNG` vào OBS (tốc độ tức thì 0ms), trong khi điện thoại thí sinh vẫn quét QR bằng link `https://...` bên ngoài bình thường!

### Bước 2: Thêm Browser Source trong OBS Studio
1. Trong **OBS Studio**, chọn Scene chứa Slide/Video thi đấu → mục **Sources** bấm **`+`** → chọn **Browser**.
2. Đặt tên là `Overlay Chuông Thi Đấu` → bấm **OK**.
3. Điền các thông số chuẩn Full HD:
   - **URL:** Dán link `/obs?room=MÃ_PHÒNG` vừa copy.
   - **Width:** `1920`
   - **Height:** `1080`
   - ✅ **Tích chọn `Control audio via OBS`** *(Cực kỳ quan trọng: OBS sẽ tự thu tiếng chuông "Ting!", tiếng Đúng/Sai, tiếng Ngôi sao hy vọng và đếm ngược 3-2-1 rất sắc nét để phát ra loa hội trường & livestream!)*
   - Bấm **OK** và kéo nguồn `Overlay Chuông Thi Đấu` lên **lớp trên cùng** của danh sách Sources.
4. *(Chống vọng âm thanh)*: Trên trang **Host (`/host`)**, giữ nguyên nút **“Loa Host: Tắt (OBS phát)”** để âm thanh chỉ phát duy nhất 1 nguồn qua OBS.
5. Trong lúc dẫn chương trình, BTC có thể **bật/tắt từ xa** *Thanh điểm*, *Đồng hồ*, *Nhãn phần thi*, hoặc *Popup QR sảnh chờ* ngay trên bảng Host mà không cần chạm vào OBS!

---

## ⚡ Khởi Động Nhanh Trên Windows (1-Click)

| File | Mục đích sử dụng |
| :--- | :--- |
| **[CHAY_ONLINE_4G.bat](CHAY_ONLINE_4G.bat)** | 🌟 **Khuyên dùng cho hội trường / trường học:** Tự động tạo đường link HTTPS công khai (tự chuyển kênh `Localhost.run` → `Pinggy 443` → `Cloudflare`), thí sinh dùng **4G/5G hay bất kỳ Wi-Fi nào** quét QR đều vào ngay. |
| **[CHAY_CHUONG.bat](CHAY_CHUONG.bat)** | Chạy chế độ nội bộ (Local / Wi-Fi LAN tại nhà hoặc tự phát Hotspot). |
| **[MO_TUONG_LUA_LAN.bat](MO_TUONG_LUA_LAN.bat)** | Mở nhanh cổng `5173` & `3001` trên Windows Firewall khi chạy chế độ Wi-Fi nội bộ. |

---

## 🌐 Triển Khai Cố Định Lên Cloud (Render / Railway / Vercel)

Nếu muốn có 1 đường link ổn định suốt nhiều ngày thi (không phụ thuộc máy Laptop mở tunnel):
- **Phương án trọn gói trên Render.com (đã có sẵn `render.yaml`):**
  - Build Command: `npm run build`
  - Start Command: `npm run start`
- **Phương án tách Frontend (Vercel) + Backend (Render/Railway):**
  - Backend: Root Directory `server`, Start `npm start`, env `CLIENT_ORIGIN=*`.
  - Frontend: Root Directory `client`, Framework `Vite`, env `VITE_SOCKET_URL=https://url-backend-cua-ban` (đã có sẵn `client/vercel.json`).
