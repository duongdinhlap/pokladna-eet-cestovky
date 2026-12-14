import { createContext, useContext, useState, type ReactNode } from "react";

/* Rozhraní česky (výchozí) a vietnamsky. Účtenka je vždy česky – je pro zákazníka a kontrolu. */
const cs = {
  app: "Pokladna",
  nav_pos: "Pokladna", nav_list: "Přehled", nav_settings: "Nastavení", logout: "Odhlásit",
  env_pg: "TESTOVACÍ REŽIM (Playground) – tržby nemají právní účinky", env_prod: "Ostrý provoz",
  // auth
  login_title: "Přihlášení zaměstnance", email: "E-mail", password: "Heslo", login: "Přihlásit",
  login_note: "Registrace není veřejná. Účet vám založí administrátor.", no_role: "Váš účet nemá přidělenou roli. Požádejte administrátora.",
  not_configured: "Aplikace ještě není připojena k databázi. Vyplňte soubor config.js (viz README).",
  // pos
  quick: "Rychlé služby", custom: "Vlastní položka", desc: "Popis", price: "Cena (Kč)", add: "Přidat",
  cart: "Doklad", empty_cart: "Klepněte na službu nebo zadejte vlastní položku.", total: "Celkem", clear: "Vyprázdnit",
  qty: "Počet", remove: "Odebrat",
  customer: "Zákazník a rezervace", customer_name: "Jméno zákazníka", customer_email: "E-mail zákazníka",
  booking_ref: "Č. rezervace / smlouvy", travel_date: "Datum odjezdu", pax: "Počet osob", note: "Poznámka (interní)",
  kind: "Typ platby", kind_full: "Plná platba", kind_deposit: "Záloha", kind_final: "Doplatek",
  order_total: "Celková cena zakázky (Kč)", paid_before: "Dříve uhrazeno", remaining: "Zbývá doplatit", use_remaining: "Doplatit zbytek",
  booking_found: "Nalezené platby k rezervaci", booking_none: "K této rezervaci zatím není žádná platba.",
  pay: "Způsob platby", m_hotove: "Hotově", m_karta: "Kartou", m_qr: "QR platba", m_prevod: "Převodem", m_brana: "Platební brána",
  eet_yes: "Eviduje se v EET", eet_no: "Neeviduje se v EET (bezkontaktní platba) – jen pro přehled plateb",
  given: "Přijato od zákazníka (Kč)", change: "Vrátit", missing: "Chybí",
  issue: "Vystavit účtenku", issuing: "Vystavuji…",
  need_booking: "U zálohy a doplatku vyplňte číslo rezervace / smlouvy.",
  choose_branch: "Provozovna tohoto zařízení",
  // receipt
  back: "Zpět", print: "Tisk", pdf: "Stáhnout PDF", email_r: "Poslat e-mailem", storno: "Storno účtenky",
  storno_q: "Opravdu stornovat tento doklad? Vytvoří se opravný doklad se zápornou částkou.", storno_reason: "Důvod storna (nepovinné)",
  storno_done: "Doklad byl stornován", storno_of: "Storno dokladu", stornoed_by: "Stornováno dokladem",
  paper: "Formát",
  send_eet: "Odeslat do EET", sending: "Odesílám do EET…", eet_ok: "Zaevidováno v EET", eet_ok_test: "Zaevidováno v TESTOVACÍM prostředí (POK bez právních účinků)",
  eet_pending: "Tržba bude zaevidována dodatečně", eet_error: "EET odmítlo tržbu", eet_na: "Platba převodem / bránou – do EET se neodesílá",
  eet_48: "Pozor: od přijetí platby uplynulo přes 48 hodin.",
  diag: "Diagnostika spojení s EET", diag_run: "Otestovat spojení (jen čtení)", diag_verify: "Ověřit podpis (ověřovací režim, nic se neeviduje)",
  // list
  from: "Od", to: "Do", all: "Vše", method: "Platba", eet_state: "Stav EET",
  st_pending: "Čeká", st_ok: "Odesláno", st_error: "Chyba", st_not_required: "Neeviduje se",
  today: "Dnes", count: "Počet dokladů", sum: "Součet", export: "Export CSV", export_1250: "CSV (Windows-1250)",
  send_pending: "Odeslat čekající do EET", pending_warn: "Neodeslané tržby", no_rows: "Žádné doklady pro zvolený filtr.",
  no: "Číslo", time: "Čas", items: "Položky", amount: "Částka",
  // settings
  s_company: "Firma", s_branches: "Provozovny", s_services: "Služby", s_users: "Uživatelé", s_eet: "EET a tisk",
  save: "Uložit", saved: "Uloženo", admin_only: "Nastavení může měnit jen administrátor.",
  vat_payer: "Plátce DPH", vat_mode: "Režim DPH (jen pro plátce)",
  ask_accountant: "Režim DPH jednotlivých služeb ověřte s účetní.",
  eet_env: "Prostředí EET", env_switch_q: "Přepnout na OSTRÝ provoz? Tržby se budou odesílat finanční správě.",
  icp_hint: "IČP = 10 číslic ze živnostenského rejstříku (jen informativně).", unit_hint: "Evidenční jednotka = číslo z DIS+ (max. 9 číslic). Nezaměňovat s IČP!",
  pos_hint: "Označení pokladny: max. 20 znaků bez diakritiky, např. LSHOP1.",
  add_branch: "Přidat provozovnu", add_service: "Přidat službu", active: "Aktivní", up: "Nahoru", down: "Dolů", delete: "Smazat",
  add_user: "Založit účet", role: "Role", block: "Zablokovat", unblock: "Odblokovat", new_password: "Nové heslo",
  idle: "Automatické odhlášení po nečinnosti (min, 0 = vypnuto)", default_paper: "Výchozí formát tisku",
  lang: "Jazyk",
};
type Dict = typeof cs;
const vi: Dict = {
  app: "Pokladna",
  nav_pos: "Bán hàng", nav_list: "Doanh thu", nav_settings: "Cài đặt", logout: "Đăng xuất",
  env_pg: "CHẾ ĐỘ THỬ (Playground) – tržba không có giá trị pháp lý", env_prod: "Đang chạy THẬT",
  login_title: "Nhân viên đăng nhập", email: "E-mail", password: "Mật khẩu", login: "Đăng nhập",
  login_note: "Không có đăng ký công khai. Admin tạo tài khoản cho bạn.", no_role: "Tài khoản chưa được cấp quyền. Hãy hỏi admin.",
  not_configured: "App chưa kết nối cơ sở dữ liệu. Hãy điền file config.js (xem README).",
  quick: "Dịch vụ hay bán", custom: "Mục khác", desc: "Mô tả", price: "Giá (Kč)", add: "Thêm",
  cart: "Hoá đơn", empty_cart: "Bấm vào dịch vụ hoặc nhập mục khác.", total: "Tổng cộng", clear: "Xoá hết",
  qty: "Số lượng", remove: "Bỏ",
  customer: "Khách hàng và đặt chỗ", customer_name: "Tên khách", customer_email: "E-mail khách",
  booking_ref: "Mã đặt chỗ / số hợp đồng", travel_date: "Ngày đi", pax: "Số người", note: "Ghi chú (nội bộ)",
  kind: "Kiểu thanh toán", kind_full: "Trả đủ", kind_deposit: "Cọc", kind_final: "Trả nốt",
  order_total: "Tổng giá trị đơn (Kč)", paid_before: "Đã trả trước đó", remaining: "Còn phải trả", use_remaining: "Trả nốt phần còn lại",
  booking_found: "Các lần thanh toán của mã này", booking_none: "Mã này chưa có lần thanh toán nào.",
  pay: "Khách trả bằng", m_hotove: "Tiền mặt", m_karta: "Thẻ", m_qr: "QR", m_prevod: "Chuyển khoản", m_brana: "Cổng thanh toán",
  eet_yes: "Có ghi EET", eet_no: "Không ghi EET (thanh toán từ xa) – chỉ để theo dõi công nợ",
  given: "Khách đưa (Kč)", change: "Trả lại", missing: "Còn thiếu",
  issue: "Xuất hoá đơn", issuing: "Đang xuất…",
  need_booking: "Cọc và trả nốt phải có mã đặt chỗ / số hợp đồng.",
  choose_branch: "Máy này ở chi nhánh",
  back: "Quay lại", print: "In", pdf: "Tải PDF", email_r: "Gửi e-mail", storno: "Hoàn tiền (storno)",
  storno_q: "Hoàn tiền hoá đơn này? Sẽ tạo hoá đơn âm tiền.", storno_reason: "Lý do (không bắt buộc)",
  storno_done: "Đã hoàn tiền", storno_of: "Hoàn tiền cho hoá đơn", stornoed_by: "Đã hoàn bằng hoá đơn",
  paper: "Khổ giấy",
  send_eet: "Gửi EET", sending: "Đang gửi EET…", eet_ok: "Đã ghi EET", eet_ok_test: "Đã gửi EET THỬ (POK không có giá trị pháp lý)",
  eet_pending: "Tržba sẽ được gửi sau", eet_error: "EET từ chối", eet_na: "Chuyển khoản / cổng thanh toán – không gửi EET",
  eet_48: "Chú ý: đã quá 48 giờ kể từ lúc nhận tiền.",
  diag: "Kiểm tra kết nối EET", diag_run: "Kiểm tra kết nối (chỉ đọc)", diag_verify: "Kiểm tra chữ ký (chế độ overeni, không ghi gì)",
  from: "Từ", to: "Đến", all: "Tất cả", method: "Thanh toán", eet_state: "Trạng thái EET",
  st_pending: "Chờ gửi", st_ok: "Đã gửi", st_error: "Lỗi", st_not_required: "Không ghi",
  today: "Hôm nay", count: "Số hoá đơn", sum: "Tổng", export: "Xuất CSV", export_1250: "CSV (Windows-1250)",
  send_pending: "Gửi các tržba đang chờ", pending_warn: "Tržba chưa gửi", no_rows: "Không có hoá đơn nào.",
  no: "Số", time: "Giờ", items: "Nội dung", amount: "Số tiền",
  s_company: "Công ty", s_branches: "Chi nhánh", s_services: "Dịch vụ", s_users: "Nhân viên", s_eet: "EET và in",
  save: "Lưu", saved: "Đã lưu", admin_only: "Chỉ admin được sửa cài đặt.",
  vat_payer: "Có đăng ký DPH", vat_mode: "Chế độ DPH (chỉ khi có DPH)",
  ask_accountant: "Chế độ DPH từng dịch vụ: hãy hỏi lại kế toán.",
  eet_env: "Môi trường EET", env_switch_q: "Chuyển sang chạy THẬT? Tržba sẽ được gửi lên cơ quan thuế.",
  icp_hint: "IČP = 10 số trong živnostenský rejstřík (chỉ để tham khảo).", unit_hint: "Evidenční jednotka = số do DIS+ cấp (tối đa 9 số). Không phải IČP!",
  pos_hint: "Mã pokladna: tối đa 20 ký tự không dấu, vd LSHOP1.",
  add_branch: "Thêm chi nhánh", add_service: "Thêm dịch vụ", active: "Đang dùng", up: "Lên", down: "Xuống", delete: "Xoá",
  add_user: "Tạo tài khoản", role: "Quyền", block: "Khoá", unblock: "Mở khoá", new_password: "Mật khẩu mới",
  idle: "Tự đăng xuất khi không dùng (phút, 0 = tắt)", default_paper: "Khổ in mặc định",
  lang: "Ngôn ngữ",
};
export type TKey = keyof Dict;
export type Lang = "cs" | "vi";
const dicts: Record<Lang, Dict> = { cs, vi };

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: TKey) => string }>({ lang: "cs", setLang: () => {}, t: (k) => cs[k] });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("pokladna-lang") === "vi" ? "vi" : "cs"));
  const setLang = (l: Lang) => { localStorage.setItem("pokladna-lang", l); document.documentElement.lang = l; setLangState(l); };
  const t = (k: TKey) => dicts[lang][k] ?? cs[k];
  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}
export const useT = () => useContext(Ctx);
