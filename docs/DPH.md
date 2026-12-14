# DPH na účtenkách – otázky pro účetní / Câu hỏi DPH cho kế toán

> **Stav dnes:** WITCH ADVISOR s.r.o. je **neplátce DPH**. Aplikace proto na účtenkách
> **nezobrazuje žádné sazby ani rozpis DPH**, jen text „Neplátce DPH“. Nic dalšího není potřeba řešit.
>
> **Hiện tại:** công ty **không đăng ký DPH** → hoá đơn **không ghi thuế**, chỉ ghi „Neplátce DPH“.

Tento dokument platí jen pro případ, že se firma **stane plátcem DPH**
(Nastavení → Firma → „Plátce DPH“). Pak se u každé služby použije zvolený režim:

| Režim v aplikaci | Co se vytiskne na účtenku |
|---|---|
| `§ 89 cestovní služba` | řádek „Zvláštní režim – cestovní služba (§ 89 zákona o DPH). DPH se nevyčísluje.“ |
| `DPH 21 %` / `12 %` / `0 %` | základ a DPH vypočtené z ceny včetně DPH |
| `Nepodléhá / osvobozeno` | „Osvobozeno / nepodléhá DPH: částka“ |

Výchozí nastavení služeb (jen odhad, **NEOVĚŘENO**):
Zájezd = § 89, Ubytování = § 89, Vízový servis = 21 %, ostatní = nepodléhá.

## ❗ Zeptejte se účetní / Hãy hỏi kế toán (aplikace to sama nerozhoduje)

1. Které služby spadají do zvláštního režimu § 89 (zájezd, samostatné ubytování, kombinace)?
   *Dịch vụ nào thuộc chế độ § 89?*
2. Letenky, autobusové jízdenky prodávané **jménem dopravce** (zprostředkování) – je naše tržba
   jen provize? Jak ji uvádět na dokladu? *Vé máy bay/xe bán hộ hãng: chỉ hoa hồng là doanh thu?*
3. Pojištění prodávané jménem pojišťovny – osvobozeno (§ 55)? Zprostředkování?
4. Vízový servis, poplatky za službu – sazba 21 %?
5. Musí účtenka u § 89 obsahovat přesné znění „zvláštní režim – cestovní služba“? Je text v aplikaci v pořádku?
6. Záloha na zájezd v režimu § 89 – vzniká daňová povinnost už při přijetí zálohy?
7. Je potřeba vystavovat zjednodušený daňový doklad, nebo stačí tato účtenka + faktura?

Text na účtence se mění v souboru `src/lib/receipt.ts` (sekce `if (sh.vat_payer)`).

## EET a DPH
EET 2.0 (verze rozhraní 4.1) **neposílá rozpis DPH** – posílá se jen celková částka tržby (`celk_trzba`).
Režim DPH tedy ovlivňuje jen text na účtence, ne data odesílaná finanční správě.
