/** Rules catalog 01–18 (spec p.13–14) in ru / uz / en. */
import type { Lang, RuleCode } from "../types";

type L = Record<Lang, string>;
export interface RuleCatalogEntry {
  code: RuleCode;
  title: L;
  check: L;
  example: L;
}

export const RULE_CATALOG: RuleCatalogEntry[] = [
  {
    code: "01",
    title: { ru: "Версия LC", uz: "LC tahriri", en: "LC version" },
    check: {
      ru: "Собрать исходный LC и все изменения, уточнить их статус. Применяются только принятые изменения.",
      uz: "Asl LC va barcha o'zgartirishlarni yig'ish, ularning holatini aniqlash. Faqat qabul qilingan o'zgartirishlar qo'llaniladi.",
      en: "Collect the original LC and all amendments and confirm their status. Only accepted amendments apply.",
    },
    example: {
      ru: "Есть две даты отгрузки, статус изменения неизвестен — запросить подтверждение, остановить зависимые выводы.",
      uz: "Ikkita jo'natish sanasi bor, o'zgartirish holati noma'lum — tasdiq so'rash, bog'liq xulosalarni to'xtatish.",
      en: "Two shipment dates, amendment status unknown — request confirmation and hold dependent conclusions.",
    },
  },
  {
    code: "02",
    title: { ru: "Комплект", uz: "To'plam", en: "Document set" },
    check: {
      ru: "Из списка LC извлечь типы документов, количество, составителя, оригиналы и копии; сверить с загруженными.",
      uz: "LC ro'yxatidan hujjat turlari, soni, tuzuvchi, asl nusxa va nusxalarni ajratish; yuklanganlar bilan solishtirish.",
      en: "Extract document types, counts, issuers, originals and copies from the LC and compare with the uploads.",
    },
    example: {
      ru: "Требуется сертификат, файл не найден — попросить добавить или отметить, что он подаётся отдельно.",
      uz: "Sertifikat talab qilinadi, fayl topilmadi — qo'shishni so'rash yoki alohida topshirilishini belgilash.",
      en: "A certificate is required but missing — ask to add it or mark it as presented separately.",
    },
  },
  {
    code: "03",
    title: { ru: "Роли", uz: "Rollar", en: "Parties" },
    check: {
      ru: "Сравнить продавца с бенефициаром, покупателя с заявителем, учитывая особые условия.",
      uz: "Sotuvchini benefitsiar bilan, xaridorni ariza beruvchi bilan solishtirish, maxsus shartlarni hisobga olgan holda.",
      en: "Compare the seller with the beneficiary and the buyer with the applicant, considering special conditions.",
    },
    example: {
      ru: "GmbH и GmbН с кириллическим символом требуют проверки. Получатель груза может быть иным лицом.",
      uz: "GmbH va kirillcha belgili GmbН tekshirishni talab qiladi. Yuk oluvchi boshqa shaxs bo'lishi mumkin.",
      en: "GmbH vs GmbН with a Cyrillic letter needs review. The consignee may be a different party.",
    },
  },
  {
    code: "04",
    title: { ru: "Номера", uz: "Raqamlar", en: "Reference numbers" },
    check: {
      ru: "Сверять номер счёта (и LC) в документах, которые на него ссылаются. Сохранять ведущие нули.",
      uz: "Unga havola qiluvchi hujjatlarda hisob (va LC) raqamini solishtirish. Boshlang'ich nollarni saqlash.",
      en: "Match the invoice (and LC) number in documents that reference it. Keep leading zeros.",
    },
    example: {
      ru: "INV-045 и INV-054 в сертификате — показать оба фрагмента и запросить сверку у составителя.",
      uz: "Sertifikatda INV-045 va INV-054 — ikkala parchani ko'rsatish va tuzuvchidan solishtirishni so'rash.",
      en: "INV-045 vs INV-054 on the certificate — show both fragments and ask the issuer to reconcile.",
    },
  },
  {
    code: "05",
    title: { ru: "Товар", uz: "Tovar", en: "Goods" },
    check: {
      ru: "Сверить обязательные характеристики товара по позиции, особенно в счёте (ст. 18(c) UCP 600).",
      uz: "Tovarning majburiy xususiyatlarini pozitsiya bo'yicha solishtirish, ayniqsa hisobda (UCP 600 18(c)).",
      en: "Match mandatory goods characteristics per line, especially on the invoice (UCP 600 art. 18(c)).",
    },
    example: {
      ru: "100% хлопок и смесь 90/10 противоречат друг другу. Общее описание в другом документе не всегда ошибка.",
      uz: "100% paxta va 90/10 aralashmasi bir-biriga zid. Boshqa hujjatdagi umumiy tavsif har doim xato emas.",
      en: "100% cotton and a 90/10 blend conflict. A general description in another document is not always an error.",
    },
  },
  {
    code: "06",
    title: { ru: "Валюта", uz: "Valyuta", en: "Currency" },
    check: {
      ru: "Извлечь код валюты по полю, сопоставить с LC. Символ $ без контекста неоднозначен.",
      uz: "Maydon bo'yicha valyuta kodini ajratish, LC bilan solishtirish. Kontekstsiz $ belgisi noaniq.",
      en: "Extract the currency code per field and compare with the LC. A bare $ sign is ambiguous.",
    },
    example: {
      ru: "USD против EUR в счёте — не выполнять автоматическую конвертацию для устранения конфликта.",
      uz: "Hisobda USD va EUR — ziddiyatni bartaraf etish uchun avtomatik konvertatsiya qilmaslik.",
      en: "USD vs EUR on the invoice — never convert automatically to hide the conflict.",
    },
  },
  {
    code: "07",
    title: { ru: "Стоимость", uz: "Qiymat", en: "Value" },
    check: {
      ru: "Перемножить цену и количество по каждой строке. Учесть согласованные скидки и сборы.",
      uz: "Har bir qatorda narx va miqdorni ko'paytirish. Kelishilgan chegirma va yig'imlarni hisobga olish.",
      en: "Multiply price by quantity per line. Account for agreed discounts and charges.",
    },
    example: {
      ru: "50 000 × $5 = $250 000. При итоге $245 000 искать скидку, затем сообщить необъяснённую разницу.",
      uz: "50 000 × $5 = $250 000. Jami $245 000 bo'lsa, chegirma qidirish, so'ng tushuntirilmagan farqni xabar qilish.",
      en: "50,000 × $5 = $250,000. With a total of $245,000 look for a discount, then report the unexplained difference.",
    },
  },
  {
    code: "08",
    title: { ru: "Лимит", uz: "Limit", en: "LC limit" },
    check: {
      ru: "Сравнить допустимую сумму LC (с допуском) с текущей подачей с учётом предыдущих использований.",
      uz: "LC ning ruxsat etilgan summasini (ruxsat bilan) oldingi foydalanishlarni hisobga olib joriy taqdimot bilan solishtirish.",
      en: "Compare the available LC amount (with tolerance) with this drawing, net of previous drawings.",
    },
    example: {
      ru: "При лимите $500 000 и уже использованных $80 000 запрос на $450 000 требует проверки остатка.",
      uz: "$500 000 limit va ishlatilgan $80 000 bo'lsa, $450 000 so'rovi qoldiqni tekshirishni talab qiladi.",
      en: "With a $500,000 limit and $80,000 already drawn, a $450,000 drawing needs a balance check.",
    },
  },
  {
    code: "09",
    title: { ru: "Допуски", uz: "Ruxsatlar", en: "Tolerances" },
    check: {
      ru: "Выделить «ровно», «около», проценты, поштучный учёт и условия частичной поставки. 5% по ст. 30(b) не даётся автоматически.",
      uz: "«Aniq», «taxminan», foizlar, dona hisobi va qisman yetkazib berish shartlarini ajratish. 30(b) bo'yicha 5% avtomatik berilmaydi.",
      en: "Identify 'exactly', 'about', percentages, unit counts and partial shipment terms. The 5% of art. 30(b) is never automatic.",
    },
    example: {
      ru: "При точном количестве 100 000 и запрете частичных поставок 99 000 требуют разбора. Не округлять до нормы.",
      uz: "Aniq miqdor 100 000 va qisman yetkazib berish taqiqlanganda 99 000 tahlil talab qiladi. Me'yorga yaxlitlamaslik.",
      en: "With exactly 100,000 and partial shipments prohibited, 99,000 needs analysis. Never round to the norm.",
    },
  },
  {
    code: "10",
    title: { ru: "Упаковка", uz: "Qadoq", en: "Packing" },
    check: {
      ru: "Для каждого вида коробок умножить их число на содержимое и сложить; сравнить с итогом листа и числом мест.",
      uz: "Har bir quti turi uchun sonini ichidagiga ko'paytirib qo'shish; varaqa jami va joylar soni bilan solishtirish.",
      en: "Multiply cartons by contents per line and sum; compare with the list total and number of packages.",
    },
    example: {
      ru: "500 × 90 = 45 000 при итоге 50 000. Проверить, нет ли других рядов или неполных коробок.",
      uz: "500 × 90 = 45 000, jami 50 000. Boshqa qatorlar yoki to'liq bo'lmagan qutilar yo'qligini tekshirish.",
      en: "500 × 90 = 45,000 against a total of 50,000. Check for other rows or partial cartons.",
    },
  },
  {
    code: "11",
    title: { ru: "Вес", uz: "Og'irlik", en: "Weight" },
    check: {
      ru: "Сравнить нетто и брутто одной партии в одних единицах: нетто не может быть больше брутто.",
      uz: "Bir partiyaning sof va yalpi og'irligini bir xil birlikda solishtirish: sof yalpidan katta bo'lishi mumkin emas.",
      en: "Compare net and gross of the same lot in the same units: net cannot exceed gross.",
    },
    example: {
      ru: "Нетто 9 500 кг, брутто 9 000 кг — запросить первичные данные склада. Не менять числа местами.",
      uz: "Sof 9 500 kg, yalpi 9 000 kg — ombordan birlamchi ma'lumotlarni so'rash. Raqamlarni almashtirmaslik.",
      en: "Net 9,500 kg, gross 9,000 kg — request primary warehouse data. Never swap the numbers.",
    },
  },
  {
    code: "12",
    title: { ru: "Партия", uz: "Partiya", en: "Consignment" },
    check: {
      ru: "Сопоставить число мест и вес брутто в накладной, упаковочном листе и сертификате.",
      uz: "Yuk xati, qadoqlash varaqasi va sertifikatdagi joylar soni va yalpi og'irlikni solishtirish.",
      en: "Match the number of packages and gross weight across the CMR, packing list and certificate.",
    },
    example: {
      ru: "21 т совпадает с 21 000 кг. Если CMR на одну из двух машин — сравнивать с её частью.",
      uz: "21 t 21 000 kg ga teng. Agar CMR ikki mashinadan biriga bo'lsa — uning qismi bilan solishtirish.",
      en: "21 t equals 21,000 kg. If the CMR covers one of two trucks, compare with its share.",
    },
  },
  {
    code: "13",
    title: { ru: "Маршрут", uz: "Marshrut", en: "Route" },
    check: {
      ru: "Разделить место принятия, отправления и назначения; сравнить нужные роли с LC.",
      uz: "Qabul qilish, jo'natish va manzil joylarini ajratish; kerakli rollarni LC bilan solishtirish.",
      en: "Separate places of taking in charge, dispatch and destination; compare each role with the LC.",
    },
    example: {
      ru: "Берлин указан только в адресе покупателя — это не доказывает доставку в Берлин.",
      uz: "Berlin faqat xaridor manzilida ko'rsatilgan — bu Berlinga yetkazishni isbotlamaydi.",
      en: "Berlin appears only in the buyer's address — that does not prove delivery to Berlin.",
    },
  },
  {
    code: "14",
    title: { ru: "Отгрузка", uz: "Jo'natish", en: "Shipment date" },
    check: {
      ru: "Определить дату отгрузки по виду перевозки и отметкам перевозчика; сравнить с последней датой LC (включительно).",
      uz: "Jo'natish sanasini tashish turi va tashuvchi belgilari bo'yicha aniqlash; LC oxirgi sanasi bilan solishtirish (shu kun ham).",
      en: "Determine the shipment date from the transport mode and carrier marks; compare with the LC latest date (inclusive).",
    },
    example: {
      ru: "Приём 21 ноября при последней дате 20 ноября — сообщить о риске. Изменить фактическую дату нельзя.",
      uz: "Oxirgi sana 20 noyabr bo'lganda 21 noyabrda qabul — xavf haqida xabar berish. Haqiqiy sanani o'zgartirib bo'lmaydi.",
      en: "Taken over on 21 Nov with a latest date of 20 Nov — flag the risk. The actual date cannot be changed.",
    },
  },
  {
    code: "15",
    title: { ru: "Подача", uz: "Topshirish", en: "Presentation" },
    check: {
      ru: "Проверить срок после отгрузки, дату истечения LC, место и закрытие банка (ст. 14(c), 29 UCP 600).",
      uz: "Jo'natishdan keyingi muddat, LC tugash sanasi, joy va bank yopilishini tekshirish (UCP 600 14(c), 29).",
      en: "Check the period after shipment, LC expiry, place and bank closures (UCP 600 arts. 14(c), 29).",
    },
    example: {
      ru: "18.11 + 10 дн. = 28.11 (суббота) → подать до пт 27.11; истечение 04.12. Перенос по ст. 29 уточнить у банка.",
      uz: "18.11 + 10 kun = 28.11 (shanba) → ju 27.11 gacha topshirish; tugash 04.12. 29-modda bo'yicha ko'chirishni bankdan aniqlash.",
      en: "18.11 + 10 days = 28.11 (Saturday) → present by Fri 27.11; expiry 04.12. Confirm any art. 29 extension with the bank.",
    },
  },
  {
    code: "16",
    title: { ru: "Заверение", uz: "Tasdiqlash", en: "Authentication" },
    check: {
      ru: "Определить требуемый вид подтверждения; сопоставить подпись, штамп, отметку перевозчика и роль.",
      uz: "Talab qilingan tasdiq turini aniqlash; imzo, muhr, tashuvchi belgisi va rolni solishtirish.",
      en: "Determine the required authentication; match signature, stamp, carrier mark and role.",
    },
    example: {
      ru: "Нечёткий штамп отправить на просмотр. Наличие рисунка не подтверждает полномочия подписанта.",
      uz: "Noaniq muhrni ko'rib chiqishga yuborish. Tasvir mavjudligi imzolovchi vakolatini tasdiqlamaydi.",
      en: "Send an unclear stamp for review. A signature image does not prove authority.",
    },
  },
  {
    code: "17",
    title: { ru: "Происхождение", uz: "Kelib chiqish", en: "Origin" },
    check: {
      ru: "Сопоставить страну, товар, обязательные ссылки и допустимого составителя сертификата.",
      uz: "Mamlakat, tovar, majburiy havolalar va sertifikatning ruxsat etilgan tuzuvchisini solishtirish.",
      en: "Match country, goods, mandatory references and the permitted issuer of the certificate.",
    },
    example: {
      ru: "Страна отправления не всегда страна происхождения. Не заполнять одно поле из другого.",
      uz: "Jo'natish mamlakati har doim ham kelib chiqish mamlakati emas. Bir maydonni boshqasidan to'ldirmaslik.",
      en: "The country of dispatch is not always the country of origin. Never fill one from the other.",
    },
  },
  {
    code: "18",
    title: { ru: "Исправления", uz: "Tuzatishlar", en: "Corrections" },
    check: {
      ru: "Сравнить версии документов, проверить видимые исправления и требуемое заверение.",
      uz: "Hujjat versiyalarini solishtirish, ko'rinadigan tuzatishlar va talab qilingan tasdiqni tekshirish.",
      en: "Compare document versions, check visible corrections and required authentication.",
    },
    example: {
      ru: "При изменённом весе запросить исправленный документ у составителя и повторить связанные проверки.",
      uz: "Og'irlik o'zgartirilganda tuzuvchidan tuzatilgan hujjatni so'rash va bog'liq tekshiruvlarni takrorlash.",
      en: "If a weight was altered, request a corrected document from the issuer and re-run related checks.",
    },
  },
];
