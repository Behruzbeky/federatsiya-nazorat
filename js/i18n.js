// UI strings. Uzbek (Latin) is primary; ru/en follow. Missing keys fall back to uz.
import { addWorkflowLabels } from './workflow-labels.js';
const D = {
  uz: {
    app: 'Federatsiya Nazorat', org: 'Oʻzbekiston isteʼmolchilar huquqlarini himoya qilish jamiyatlari federatsiyasi',
    tagline: 'Aʼzolar, badallar va ajratmalarning yagona elektron nazorati',
    login: 'Tizimga kirish', loginHint: 'Kirish uchun rolni tanlang',
    username: 'Login', password: 'Parol', role: 'Rol', next: 'Davom etish', signIn: 'Kirish', back: 'Orqaga',
    otpTitle: 'Ikki bosqichli tasdiqlash', otpHint: 'Telefoningizga yuborilgan 6 xonali kod (demo: 246810)', otpBad: 'Kod notoʻgʻri',
    secure: 'Demo: 2FA va audit jurnali namunasi',
    demoBanner: 'haqiqiy autentifikatsiya yoʻq, sintetik maʼlumotlar',
    pp: 'f.b.', vsPrev: 'Oʻtgan oyga nisbatan oʻzgarish', liveFeed: 'Jonli tushumlar', liveNote: 'bank koʻchirmasidan real vaqtda (demo oqim)', regionsCollect: 'Hududlar boʻyicha yigʻiluvchanlik', pause: 'Pauza', resume: 'Davom',
    disclaimer: 'Norasmiy konsepsiya-demo. Bu haqiqiy kirish sahifasi emas — hech qanday maʼlumot yuborilmaydi va saqlanmaydi.', concept: 'Konsepsiya · MVP demo', logout: 'Chiqish',
    search: 'Qidirish: aʼzo, jamiyat, tranzaksiya…',
    // nav
    dashboard: 'Boshqaruv paneli', members: 'Aʼzolar reyestri', fees: 'Aʼzolik badallari', bank: 'Bank tushumlari',
    distribution: 'Ajratmalar hisobi', transfers: 'Oʻtkazmalar nazorati', groups: 'Tayanch guruhlar', reports: 'Hisobotlar',
    alerts: 'Bildirishnomalar', audit: 'Audit jurnali', settings: 'Qoidalar va rollar',
    // roles
    r_head: 'Markaziy apparat rahbariyati', r_fin: 'Markaziy moliya-nazorat xizmati', r_region: 'Hududiy birlashma rahbari',
    r_chair: 'Tuman (shahar) jamiyati raisi', r_acc: 'Buxgalter', r_group: 'Tayanch guruh rahbari', r_auditor: 'Ichki auditor', r_admin: 'Tizim administratori',
    // scope
    republic: 'Respublika', region: 'Hudud', society: 'Jamiyat', group: 'Tayanch guruh', center: 'Markaziy apparat', all: 'Barchasi',
    // kpi
    k_members: 'Aʼzolar soni', k_collect: 'Badallar yigʻiluvchanligi', k_debt: 'Qarzdorlik', k_timely: 'Oʻtkazmalar oʻz vaqtida',
    k_overdue: 'Muddati oʻtgan', k_registers: 'Reyestrlar oʻz vaqtida', k_discrep: 'Taqsimot tafovuti', k_docs: 'Xarajatlar hujjat bilan',
    received: 'Tushum', charged: 'Hisoblangan', plan: 'Reja', fact: 'Fakt', ytd: 'yil boshidan', thisMonth: 'shu oy',
    receiptsByMonth: 'Tushumlar dinamikasi', regionsRank: 'Hududlar toʻlov intizomi', overdueList: 'Muddati oʻtgan majburiyatlar',
    distShare: '{m} taqsimoti', deadlines: 'Yaqin muddatlar', pipeline: 'Pul oqimi zanjiri',
    p1: 'Aʼzo', p2: 'Badal hisoblandi', p3: 'Bankka tushdi', p4: 'Ajratma hisoblandi', p5: 'Toʻlov topshiriqnomasi', p6: 'Bank tasdigʻi', p7: 'Hisobot', p8: 'Audit',
    // table/common
    name: 'F.I.Sh.', id: 'ID', status: 'Holat', date: 'Sana', amount: 'Summa', sum: 'soʻm', actions: 'Amallar', details: 'Batafsil',
    filter: 'Filtr', export: 'Eksport', import: 'Import', add: 'Qoʻshish', save: 'Saqlash', cancel: 'Bekor qilish', close: 'Yopish',
    total: 'Jami', count: 'Soni', page: 'sahifa', of: 'dan', rows: 'qator', noData: 'Maʼlumot topilmadi', from: 'Kimdan', to: 'Kimga',
    period: 'Davr', due: 'Muddat', paid: 'Toʻlangan', left: 'Qoldiq', days: 'ish kuni', basis: 'Asos', user: 'Foydalanuvchi', object: 'Obyekt',
    active: 'Faol', suspended: 'Toʻxtatilgan', transferred: 'Koʻchirilgan', leftM: 'Chiqqan',
    pensioner: 'Pensioner −50%', disabled: 'Nogironligi bor −100%', student: 'Talaba −50%', noBenefit: 'Imtiyozsiz',
    joined: 'Qabul sanasi', order: 'Buyruq', doc: 'Aʼzolik hujjati', benefit: 'Imtiyoz', phone: 'Telefon', debtM: 'Qarz', months: 'oy',
    history: 'Oʻzgarishlar tarixi', tariff: 'Tarif', entryFee: 'Kirish badali', monthlyFee: 'Oylik badal', decision: 'Qaror',
    // bank
    matched: 'Aniqlangan', unclear: 'Aniqlik kiritish talab etiladi', duplicate: 'Takroriy (hisobga olinmaydi)', payer: 'Toʻlovchi', purpose: 'Toʻlov maqsadi',
    account: 'Hisob raqami', uploadStatement: 'Koʻchirma yuklash (CSV)', dropHint: 'CSV faylni bu yerga tashlang yoki tanlang: id;sana;summa;toʻlovchi;hisob;maqsad',
    assign: 'Biriktirish', importedN: 'Yuklandi: {n} ta, takroriy: {d} ta', bankOnly: 'Bank hujjatisiz tushum tasdiqlanmaydi',
    // distribution
    source: 'Mablagʻ manbai', s_society: 'Tuman (shahar) jamiyatiga tushgan, taqsimlanadigan', s_regionDirect: 'Hududiy birlashma bevosita yigʻgan badallar',
    s_regionOther: 'Hududiy birlashmaning boshqa taqsimlanadigan tushumlari', s_regionFromSocieties: 'Jamiyatlardan kelgan majburiy ajratmalar', s_restricted: 'Grant, xayriya, maqsadli mablagʻ',
    to_region: 'Hududiy birlashmaga', to_center: 'Federatsiya markaziy apparatiga', to_society: 'Jamiyat ixtiyorida', to_groups: 'Tayanch guruhlarni qoʻllab-quvvatlash',
    calc: 'Hisoblash', ruleVer: 'Qoida versiyasi', check100: 'Jami = tushum (100%)', blocked_redistribution: 'Qayta taqsimlash taqiqlangan: bu mablagʻlar 10/36/54 boʻyicha taqsimlanmaydi.',
    blocked_separate: 'Bu mablagʻlar alohida hisobga olinadi va taqsimlanmaydi.', clarify: 'Nisbat aniqlashtirilishi kerak (Ilova 2)', rounding: 'Yaxlitlash farqi oxirgi yoʻnalishga qoʻshiladi',
    // transfers
    pending: 'Kutilmoqda', ordered: 'Topshiriqnoma berildi', done: 'Bajarildi', doneLate: 'Kechikib bajarildi', partial: 'Qisman', unconfirmed: 'Bank tasdigʻi yoʻq', overdue: 'Muddati oʻtgan',
    obligation: 'Majburiyat', orderNo: 'Topshiriqnoma', bankConf: 'Bank tasdigʻi', overdueDays: 'Kechikish', createOrder: 'Topshiriqnoma yaratish', attachBank: 'Bank tasdigʻini biriktirish',
    sod: 'Kiritgan va tasdiqlovchi turli shaxslar boʻlishi shart', escalation: 'Eskalatsiya zanjiri',
    e1: '2 ish kuni oldin — buxgalterga', e2: 'Muddat kuni — rahbarga', e3: 'Muddat oʻtgach — yuqori rahbarga', e4: 'Uzoq kechikish — moliyaviy nazorat xizmatiga',
    // groups
    allocated: 'Ajratilgan (10%)', spent: 'Sarflangan', balance: 'Qoldiq', expenses: 'Xarajatlar', withDoc: 'Hujjat bilan', noDoc: 'Hujjat yoʻq', head: 'Rahbar', membersN: 'Aʼzolar',
    // reports
    rep_monthly: 'Oylik moliyaviy hisobot', rep_recon: 'Reyestr va tushumlar solishtirma dalolatnomasi', rep_registry: 'Aʼzolar reyestri koʻchirmasi',
    rep_transfers: 'Ajratmalar oʻtkazilishi hisoboti', rep_groups: 'Tayanch guruhlar mablagʻlari hisoboti', rep_kpi: 'KPI koʻrsatkichlari', registers: 'Reyestrlar topshirilishi',
    submitted: 'Topshirildi', notSubmitted: 'Topshirilmagan', late: 'Kech', onTime: 'Oʻz vaqtida', version: 'Versiya',
    // alerts
    tasks: 'Topshiriqlar', assignee: 'Ijrochi', measures: 'Koʻrilgan choralar', closeTask: 'Yopish', closed: 'Yopilgan', open: 'Ochiq',
    a_overdue: 'Ajratma muddati oʻtdi', a_unclear: 'Aniqlanmagan tushum', a_register: 'Reyestr topshirilmadi', a_soon: 'Muddat yaqinlashmoqda',
    // settings
    rulesTitle: 'Taqsimot qoidalari (versiyalangan)', tariffsTitle: 'Tariflar', rolesTitle: 'Rollar va vakolatlar', calendar: 'Ish kunlari kalendari',
    readOnly: 'Faqat koʻrish', perm_view: 'Koʻrish', perm_edit: 'Kiritish', perm_approve: 'Tasdiqlash', perm_admin: 'Sozlash',
    demoNote: 'Demo maʼlumotlar. Tarif va qoidalar Kengash qarorlari bilan tasdiqlanishi kerak.',
    saved: 'Saqlandi', exported: 'Fayl tayyorlandi', actionLogged: 'Amal audit jurnaliga yozildi',
  },
  ru: {
    org: 'Федерация обществ защиты прав потребителей Узбекистана', tagline: 'Единый электронный контроль членов, взносов и отчислений',
    login: 'Вход в систему', loginHint: 'Выберите роль для входа', username: 'Логин', password: 'Пароль', role: 'Роль',
    next: 'Продолжить', signIn: 'Войти', back: 'Назад', otpTitle: 'Двухфакторное подтверждение', otpHint: '6-значный код из SMS (демо: 246810)', otpBad: 'Неверный код',
    secure: 'Демо: образец 2FA и журнала аудита',
    demoBanner: 'без настоящей аутентификации, синтетические данные',
    pp: 'п.п.', vsPrev: 'Изменение к прошлому месяцу', liveFeed: 'Поступления онлайн', liveNote: 'из банковской выписки в реальном времени (демо-поток)', regionsCollect: 'Собираемость по регионам', pause: 'Пауза', resume: 'Продолжить',
    disclaimer: 'Неофициальный концепт-демо. Это не настоящая страница входа — никакие данные не отправляются и не сохраняются.', concept: 'Концепция · MVP демо', logout: 'Выйти', search: 'Поиск: член, общество, транзакция…',
    dashboard: 'Панель управления', members: 'Реестр членов', fees: 'Членские взносы', bank: 'Банковские поступления', distribution: 'Расчет отчислений',
    transfers: 'Контроль перечислений', groups: 'Опорные группы', reports: 'Отчетность', alerts: 'Уведомления', audit: 'Журнал аудита', settings: 'Правила и роли',
    r_head: 'Руководство центрального аппарата', r_fin: 'Центральная финансово-контрольная служба', r_region: 'Руководитель территориального объединения',
    r_chair: 'Председатель районного (городского) общества', r_acc: 'Бухгалтер', r_group: 'Руководитель опорной группы', r_auditor: 'Внутренний аудитор', r_admin: 'Администратор системы',
    republic: 'Республика', region: 'Регион', society: 'Общество', group: 'Опорная группа', center: 'Центральный аппарат', all: 'Все',
    k_members: 'Членов Федерации', k_collect: 'Собираемость взносов', k_debt: 'Задолженность', k_timely: 'Своевременность перечислений', k_overdue: 'Просрочено',
    k_registers: 'Реестры в срок', k_discrep: 'Расхождение распределения', k_docs: 'Расходы с документами', received: 'Поступления', charged: 'Начислено', plan: 'План', fact: 'Факт',
    ytd: 'с начала года', thisMonth: 'за месяц', receiptsByMonth: 'Динамика поступлений', regionsRank: 'Платежная дисциплина территорий', overdueList: 'Просроченные обязательства',
    distShare: 'Распределение за {m}', deadlines: 'Ближайшие сроки', pipeline: 'Цепочка движения средств',
    p1: 'Член', p2: 'Начисление', p3: 'Поступление', p4: 'Расчет отчислений', p5: 'Платежное поручение', p6: 'Подтверждение банка', p7: 'Отчет', p8: 'Аудит',
    name: 'Ф.И.О.', status: 'Статус', date: 'Дата', amount: 'Сумма', sum: 'сум', actions: 'Действия', details: 'Подробнее', filter: 'Фильтр', export: 'Экспорт', import: 'Импорт',
    add: 'Добавить', save: 'Сохранить', cancel: 'Отмена', close: 'Закрыть', total: 'Итого', count: 'Кол-во', page: 'стр.', of: 'из', rows: 'строк', noData: 'Нет данных',
    from: 'От кого', to: 'Кому', period: 'Период', due: 'Срок', paid: 'Оплачено', left: 'Остаток', days: 'раб. дн.', basis: 'Основание', user: 'Пользователь', object: 'Объект',
    active: 'Активен', suspended: 'Приостановлен', transferred: 'Переведен', leftM: 'Вышел', pensioner: 'Пенсионер −50%', disabled: 'Инвалидность −100%', student: 'Студент −50%', noBenefit: 'Без льгот',
    joined: 'Дата приема', order: 'Приказ', doc: 'Членский документ', benefit: 'Льгота', phone: 'Телефон', debtM: 'Долг', months: 'мес.', history: 'История изменений',
    tariff: 'Тариф', entryFee: 'Вступительный', monthlyFee: 'Ежемесячный', decision: 'Решение',
    matched: 'Идентифицировано', unclear: 'Требуется уточнение', duplicate: 'Повтор (не учитывается)', payer: 'Плательщик', purpose: 'Назначение', account: 'Счет',
    uploadStatement: 'Загрузить выписку (CSV)', dropHint: 'Перетащите CSV или выберите файл: id;дата;сумма;плательщик;счет;назначение', assign: 'Привязать',
    importedN: 'Загружено: {n}, повторов: {d}', bankOnly: 'Без банковского документа поступление не подтверждается',
    source: 'Источник средств', s_society: 'Поступления районного (городского) общества, подлежащие распределению', s_regionDirect: 'Взносы, собранные территориальным объединением напрямую',
    s_regionOther: 'Иные распределяемые поступления территориального объединения', s_regionFromSocieties: 'Обязательные отчисления от обществ', s_restricted: 'Гранты, пожертвования, целевые средства',
    to_region: 'Территориальному объединению', to_center: 'Центральному аппарату', to_society: 'В распоряжении общества', to_groups: 'На поддержку опорных групп',
    calc: 'Рассчитать', ruleVer: 'Версия правила', check100: 'Итого = поступление (100%)', blocked_redistribution: 'Повторное распределение запрещено: эти средства не распределяются по 10/36/54.',
    blocked_separate: 'Эти средства учитываются обособленно и не распределяются.', clarify: 'Соотношение требует уточнения (Прил. 2)', rounding: 'Разница округления — в последнее направление',
    pending: 'Ожидается', ordered: 'Поручение выдано', done: 'Исполнено', doneLate: 'Исполнено с опозданием', partial: 'Частично', unconfirmed: 'Нет подтверждения банка', overdue: 'Просрочено',
    obligation: 'Обязательство', orderNo: 'Поручение', bankConf: 'Подтверждение банка', overdueDays: 'Просрочка', createOrder: 'Создать поручение', attachBank: 'Привязать подтверждение банка',
    sod: 'Ввод и подтверждение — разными лицами', escalation: 'Цепочка эскалации', e1: 'За 2 раб. дня — бухгалтеру', e2: 'В день срока — руководителю', e3: 'После просрочки — вышестоящему', e4: 'Длительная — финконтролю',
    allocated: 'Выделено (10%)', spent: 'Израсходовано', balance: 'Остаток', expenses: 'Расходы', withDoc: 'С документом', noDoc: 'Без документа', head: 'Руководитель', membersN: 'Членов',
    rep_monthly: 'Ежемесячный финансовый отчет', rep_recon: 'Акт сверки реестра и поступлений', rep_registry: 'Выгрузка реестра членов', rep_transfers: 'Отчет о перечислении отчислений',
    rep_groups: 'Отчет по средствам опорных групп', rep_kpi: 'Показатели KPI', registers: 'Сдача реестров', submitted: 'Сдан', notSubmitted: 'Не сдан', late: 'С опозданием', onTime: 'В срок', version: 'Версия',
    tasks: 'Поручения', assignee: 'Исполнитель', measures: 'Принятые меры', closeTask: 'Закрыть', closed: 'Закрыто', open: 'Открыто',
    a_overdue: 'Просрочено отчисление', a_unclear: 'Неидентифицированное поступление', a_register: 'Реестр не сдан', a_soon: 'Приближается срок',
    rulesTitle: 'Правила распределения (версии)', tariffsTitle: 'Тарифы', rolesTitle: 'Роли и полномочия', calendar: 'Календарь рабочих дней', readOnly: 'Только просмотр',
    perm_view: 'Просмотр', perm_edit: 'Ввод', perm_approve: 'Утверждение', perm_admin: 'Настройка', demoNote: 'Демо-данные. Тарифы и правила подлежат утверждению решениями Совета.',
    saved: 'Сохранено', exported: 'Файл сформирован', actionLogged: 'Действие записано в журнал аудита',
  },
  en: {
    org: 'Federation of Consumer Rights Protection Societies of Uzbekistan', tagline: 'Unified electronic control of members, fees and allocations',
    login: 'Sign in', loginHint: 'Choose a role to sign in', username: 'Login', password: 'Password', role: 'Role', next: 'Continue', signIn: 'Sign in', back: 'Back',
    otpTitle: 'Two-factor verification', otpHint: '6-digit SMS code (demo: 246810)', otpBad: 'Wrong code', secure: 'Demo: sample 2FA and audit trail',
    demoBanner: 'no real authentication, synthetic data',
    pp: 'pp', vsPrev: 'Change vs previous month', liveFeed: 'Live receipts', liveNote: 'from the bank feed in real time (demo stream)', regionsCollect: 'Collection by region', pause: 'Pause', resume: 'Resume',
    disclaimer: 'Unofficial concept demo. This is not a real sign-in page — no data is sent or stored.', concept: 'Concept · MVP demo', logout: 'Sign out',
    search: 'Search: member, society, transaction…', dashboard: 'Dashboard', members: 'Member registry', fees: 'Membership fees', bank: 'Bank receipts', distribution: 'Allocation calculator',
    transfers: 'Transfer control', groups: 'Support groups', reports: 'Reports', alerts: 'Notifications', audit: 'Audit log', settings: 'Rules & roles',
    r_head: 'Central office leadership', r_fin: 'Central finance & control', r_region: 'Territorial association head', r_chair: 'District society chair', r_acc: 'Accountant',
    r_group: 'Support group head', r_auditor: 'Internal auditor', r_admin: 'System administrator', republic: 'Republic', region: 'Region', society: 'Society', group: 'Support group', center: 'Central office', all: 'All',
    k_members: 'Members', k_collect: 'Fee collection rate', k_debt: 'Arrears', k_timely: 'On-time transfers', k_overdue: 'Overdue', k_registers: 'Registers on time', k_discrep: 'Allocation variance', k_docs: 'Expenses documented',
    received: 'Received', charged: 'Charged', plan: 'Plan', fact: 'Actual', ytd: 'year to date', thisMonth: 'this month', receiptsByMonth: 'Receipts trend', regionsRank: 'Regional payment discipline',
    overdueList: 'Overdue obligations', distShare: '{m} allocation', deadlines: 'Upcoming deadlines', pipeline: 'Money flow chain',
    p1: 'Member', p2: 'Fee charged', p3: 'Bank receipt', p4: 'Allocation', p5: 'Payment order', p6: 'Bank confirmation', p7: 'Report', p8: 'Audit',
    name: 'Full name', status: 'Status', date: 'Date', amount: 'Amount', sum: 'UZS', actions: 'Actions', details: 'Details', filter: 'Filter', export: 'Export', import: 'Import', add: 'Add', save: 'Save',
    cancel: 'Cancel', close: 'Close', total: 'Total', count: 'Count', page: 'page', of: 'of', rows: 'rows', noData: 'No data', from: 'From', to: 'To', period: 'Period', due: 'Due', paid: 'Paid', left: 'Outstanding',
    days: 'work days', basis: 'Basis', user: 'User', object: 'Object', active: 'Active', suspended: 'Suspended', transferred: 'Transferred', leftM: 'Left',
    pensioner: 'Pensioner −50%', disabled: 'Disability −100%', student: 'Student −50%', noBenefit: 'No benefit', joined: 'Joined', order: 'Order', doc: 'Member card', benefit: 'Benefit', phone: 'Phone',
    debtM: 'Debt', months: 'mo', history: 'Change history', tariff: 'Tariff', entryFee: 'Entry fee', monthlyFee: 'Monthly fee', decision: 'Decision',
    matched: 'Matched', unclear: 'Needs clarification', duplicate: 'Duplicate (ignored)', payer: 'Payer', purpose: 'Purpose', account: 'Account', uploadStatement: 'Upload statement (CSV)',
    dropHint: 'Drop a CSV or pick a file: id;date;amount;payer;account;purpose', assign: 'Assign', importedN: 'Imported: {n}, duplicates: {d}', bankOnly: 'No receipt is confirmed without a bank document',
    source: 'Source of funds', s_society: 'District society receipts subject to allocation', s_regionDirect: 'Fees collected directly by the territorial association', s_regionOther: 'Other allocable receipts of the association',
    s_regionFromSocieties: 'Mandatory allocations received from societies', s_restricted: 'Grants, donations, earmarked funds', to_region: 'Territorial association', to_center: 'Federation central office',
    to_society: 'Retained by society', to_groups: 'Support groups', calc: 'Calculate', ruleVer: 'Rule version', check100: 'Total = receipt (100%)',
    blocked_redistribution: 'Re-allocation is blocked: these funds are not split 10/36/54.', blocked_separate: 'These funds are accounted separately and not allocated.',
    clarify: 'Ratio to be confirmed (Annex 2)', rounding: 'Rounding difference goes to the last line', pending: 'Pending', ordered: 'Order issued', done: 'Completed', doneLate: 'Completed late',
    partial: 'Partial', unconfirmed: 'No bank confirmation', overdue: 'Overdue', obligation: 'Obligation', orderNo: 'Order', bankConf: 'Bank confirmation', overdueDays: 'Delay',
    createOrder: 'Create payment order', attachBank: 'Attach bank confirmation', sod: 'Entry and approval by different people', escalation: 'Escalation chain',
    e1: '2 work days before — accountant', e2: 'On due date — head', e3: 'After due — superior', e4: 'Long overdue — finance control',
    allocated: 'Allocated (10%)', spent: 'Spent', balance: 'Balance', expenses: 'Expenses', withDoc: 'Documented', noDoc: 'No document', head: 'Head', membersN: 'Members',
    rep_monthly: 'Monthly financial report', rep_recon: 'Registry vs receipts reconciliation', rep_registry: 'Member registry export', rep_transfers: 'Allocation transfer report',
    rep_groups: 'Support group funds report', rep_kpi: 'KPI indicators', registers: 'Register submissions', submitted: 'Submitted', notSubmitted: 'Not submitted', late: 'Late', onTime: 'On time', version: 'Version',
    tasks: 'Tasks', assignee: 'Assignee', measures: 'Measures taken', closeTask: 'Close', closed: 'Closed', open: 'Open',
    a_overdue: 'Allocation overdue', a_unclear: 'Unidentified receipt', a_register: 'Register not submitted', a_soon: 'Deadline approaching',
    rulesTitle: 'Allocation rules (versioned)', tariffsTitle: 'Tariffs', rolesTitle: 'Roles & permissions', calendar: 'Working-day calendar', readOnly: 'Read only',
    perm_view: 'View', perm_edit: 'Enter', perm_approve: 'Approve', perm_admin: 'Configure', demoNote: 'Demo data. Tariffs and rules must be approved by Council decisions.',
    saved: 'Saved', exported: 'File ready', actionLogged: 'Action recorded in audit log',
  },
};
Object.assign(D.uz, {"kind":"Manba","memberDues":"Aʼzolik badali","sponsor":"Homiylik","grant":"Grant","aid":"Begʻaraz yordam","loanAid":"Qaytariladigan yordam","otherReceipt":"Boshqa tushum","bankOnly":"Koʻchirmani yuklang, keyin tushum manbasini tasdiqlang."});
Object.assign(D.ru, {"kind":"Источник поступления","memberDues":"Членский взнос","sponsor":"Спонсорство","grant":"Грант","aid":"Безвозмездная помощь","loanAid":"Возвратная помощь","otherReceipt":"Прочее поступление","bankOnly":"Загрузите выписку и уточните источник каждого поступления."});
Object.assign(D.en, {"kind":"Receipt category","memberDues":"Membership dues","sponsor":"Sponsorship","grant":"Grant","aid":"Non-repayable aid","loanAid":"Repayable aid","otherReceipt":"Other receipt","bankOnly":"Upload a statement and review each receipt category."});
D.uz.r_overview = 'Barcha imkoniyatlar';
D.ru.r_overview = 'Все возможности';
D.en.r_overview = 'All features';
Object.assign(D.uz,{ groupShare:'Tayanch guruhlar ulushi (kamida 10%)',blocked_groupRate:'Ulush kamida 10% boʻlishi va mavjud qoldiqdan oshmasligi kerak.' });
Object.assign(D.ru,{ groupShare:'Доля опорных групп (минимум 10%)',blocked_groupRate:'Доля должна быть не ниже 10% и не выше доступного остатка.' });
Object.assign(D.en,{ groupShare:'Support group share (at least 10%)',blocked_groupRate:'Enter at least 10%, within the available balance.' });
D.uz.cardNo = 'Aʼzolik guvohnomasi raqami';
D.ru.cardNo = 'Номер членского билета';
D.en.cardNo = 'Membership card number';
Object.assign(D.uz,{employer:'Ish joyi (tashkilot)',address:'Yashash manzili',workAddress:'Tashkilot manzili'});
Object.assign(D.ru,{employer:'Место работы (организация)',address:'Адрес проживания',workAddress:'Адрес организации'});
Object.assign(D.en,{employer:'Employer',address:'Home address',workAddress:'Employer address'});
D.uz.contactInfo = 'Aloqa maʼlumotlarini tahrirlash'; D.ru.contactInfo = 'Изменить контактные данные'; D.en.contactInfo = 'Edit contact details';
D.uz.memberContactHint = 'Faqat hisob uchun zarur maʼlumotlarni kiriting. Yashash joyi uchun shahar yoki tuman kifoya.';
D.ru.memberContactHint = 'Указывайте только сведения, необходимые для учёта. Для места проживания достаточно города или района.';
D.en.memberContactHint = 'Enter only details needed for the register. A town or district is sufficient for residence.';
addWorkflowLabels(D);
Object.assign(D.ru,{contacts:'Контакты',officer:'Контактное лицо',call:'Позвонить',mail:'Написать письмо',email:'Электронная почта',vcard:'Скачать контакт',noContacts:'Телефон и почта пока не указаны.'});
Object.assign(D.uz,{contacts:'Kontaktlar',officer:'Masʼul shaxs',call:'Qoʻngʻiroq qilish',mail:'Xat yozish',email:'Elektron pochta',vcard:'Kontaktni yuklash',noContacts:'Telefon va pochta hali kiritilmagan.'});
Object.assign(D.en,{contacts:'Contacts',officer:'Contact person',call:'Call',mail:'Send email',email:'Email',vcard:'Download contact',noContacts:'Phone and email have not been added.'});
Object.assign(D.uz,{autoNote:'Avtomatik ajratma: har bir tasdiqlangan aʼzolik badalidan darhol jamiyat tushumidan 20% hududiy birlashmaga va 10% Federatsiyaga, birlashma bevosita yigʻgan badaldan 36% Federatsiyaga topshiriq yaratiladi.',autoDone:'avtomatik taqsimlangan',auto:'avtomatik',autoSplitN:'{n} ta badal avtomatik taqsimlandi',resplit:'Qoʻlda qayta hisoblash',resplitPaid:'Ajratma boʻyicha toʻlov boʻlgan — avval tuzatish kiriting.'});
Object.assign(D.ru,{autoNote:'Автоматические отчисления: с каждого подтверждённого членского взноса сразу создаются обязательства — из поступлений общества 20% территориальному объединению и 10% Федерации, из взносов, собранных объединением напрямую, 36% Федерации.',autoDone:'распределено автоматически',auto:'автоматически',autoSplitN:'Автоматически распределено взносов: {n}',resplit:'Пересчитать вручную',resplitPaid:'По отчислению уже есть оплата — сначала внесите корректировку.'});
Object.assign(D.en,{autoNote:'Automatic deductions: every confirmed membership-dues receipt immediately creates obligations — from society receipts 20% to the regional association and 10% to the Federation; from dues the association collects directly, 36% to the Federation.',autoDone:'split automatically',auto:'automatic',autoSplitN:'{n} dues receipts split automatically',resplit:'Recalculate by hand',resplitPaid:'This split already has payments — enter a correction first.'});
Object.assign(D.uz,{storageCorrupt:'Brauzerdagi saqlangan maʼlumotlar shikastlangan edi — ular chetga olindi, dastur toza demo maʼlumotlar bilan ochildi.',storageFull:'Brauzer xotirasi toʻldi: oxirgi oʻzgarish ekranda bor, lekin SAQLANMADI. Sahifani yangilamang.',r_overview:'Demo: barcha imkoniyatlar',badConfirm:'Summa qoldiqdan oshmasligi, sana esa kelajakda boʻlmasligi kerak.'});
Object.assign(D.ru,{storageCorrupt:'Сохранённые в браузере данные были повреждены — они отложены, программа открыта с чистыми демо-данными.',storageFull:'Память браузера переполнена: последнее изменение видно на экране, но НЕ СОХРАНЕНО. Не обновляйте страницу.',r_overview:'Демо: все возможности',badConfirm:'Сумма не может превышать остаток, а дата — быть в будущем.'});
Object.assign(D.en,{storageCorrupt:'The data saved in this browser was damaged — it was set aside and the app opened with clean demo data.',storageFull:'Browser storage is full: the last change is on screen but was NOT saved. Do not reload the page.',r_overview:'Demo: all features',badConfirm:'The amount cannot exceed the balance and the date cannot be in the future.'});
Object.assign(D.uz,{"sampleCsv": "Namuna CSV"});
Object.assign(D.ru,{"sampleCsv": "Пример CSV"});
Object.assign(D.en,{"sampleCsv": "Sample CSV"});
// import rejections
Object.assign(D.uz,{"rejectedN": "Rad etildi: {n} ta", "h_line": "Satr", "h_reason": "Sabab", "rj_cols": "Ustunlar yetarli emas (kamida: id; sana; summa)", "rj_id": "Tranzaksiya raqami notoʻgʻri", "rj_acc": "Hisob raqami 20 belgidan iborat boʻlishi kerak", "rj_amt": "Summa notoʻgʻri yoki nolga teng", "rj_date": "Sana notoʻgʻri (KK.OO.YYYY)", "rj_period": "Sana joriy yildan tashqarida yoki kelajakda", "rj_scope": "Hisob sizning hududingizga tegishli emas", "rj_closed": "Bu oy yopilgan — avval qayta oching"});
Object.assign(D.ru,{"rejectedN": "Отклонено: {n}", "h_line": "Строка", "h_reason": "Причина", "rj_cols": "Не хватает столбцов (нужно минимум: id; дата; сумма)", "rj_id": "Неверный номер операции", "rj_acc": "Номер счёта должен состоять из 20 символов", "rj_amt": "Сумма неверна или равна нулю", "rj_date": "Неверная дата (ДД.ММ.ГГГГ)", "rj_period": "Дата вне текущего года или в будущем", "rj_scope": "Счёт не относится к вашей зоне", "rj_closed": "Месяц закрыт — сначала откройте его заново"});
Object.assign(D.en,{"rejectedN": "Rejected: {n}", "h_line": "Line", "h_reason": "Reason", "rj_cols": "Too few columns (need at least id; date; amount)", "rj_id": "Invalid transaction ID", "rj_acc": "Account number must be 20 characters", "rj_amt": "Amount is invalid or zero", "rj_date": "Invalid date (DD.MM.YYYY)", "rj_period": "Date outside the current year or in the future", "rj_scope": "Account is outside your scope", "rj_closed": "Month is closed: reopen it first"});
Object.assign(D.uz,{"advance": "Avans", "advanceKept": "Qarzdan ortiq {n} soʻm aʼzoning avansi sifatida saqlandi"});
Object.assign(D.ru,{"advance": "Аванс (переплата)", "advanceKept": "Сверх долга {n} сум сохранено как аванс члена"});
Object.assign(D.en,{"advance": "Advance (overpaid)", "advanceKept": "{n} UZS above the debt kept as the member's advance"});
// plural forms and audit kinds
Object.assign(D.uz,{"rows_one": "qator", "rows_few": "qator", "rows_many": "qator", "ak_login": "Kirish", "ak_import": "Koʻchirma", "ak_confirm": "Bank tasdigʻi", "ak_order": "Topshiriqnoma", "ak_member": "Aʼzo", "ak_rule": "Qoida", "ak_register": "Reyestr", "ak_task": "Topshiriq"});
Object.assign(D.ru,{"rows_one": "строка", "rows_few": "строки", "rows_many": "строк", "ak_login": "Вход", "ak_import": "Выписка", "ak_confirm": "Подтверждение банка", "ak_order": "Поручение", "ak_member": "Член", "ak_rule": "Правило", "ak_register": "Реестр", "ak_task": "Задача"});
Object.assign(D.en,{"rows_one": "row", "rows_few": "rows", "rows_many": "rows", "ak_login": "Sign-in", "ak_import": "Statement", "ak_confirm": "Bank confirmation", "ak_order": "Payment order", "ak_member": "Member", "ak_rule": "Rule", "ak_register": "Register", "ak_task": "Task"});
Object.assign(D.uz,{"periodClosedOk": "{o} · {m}: oy yopildi", "periodReopened": "{o} · {m}: oy qayta ochildi"});
Object.assign(D.ru,{"periodClosedOk": "{o} · {m}: месяц закрыт", "periodReopened": "{o} · {m}: месяц открыт заново"});
Object.assign(D.en,{"periodClosedOk": "{o} · {m}: month closed", "periodReopened": "{o} · {m}: month reopened"});
Object.assign(D.uz,{"au_assign": "Tushum aʼzo/jamiyatga biriktirildi", "au_autosplit": "Ajratma avtomatik hisoblandi", "au_fix": "Tushum manbasi tuzatildi"});
Object.assign(D.ru,{"au_assign": "Поступление привязано к обществу", "au_autosplit": "Отчисления рассчитаны автоматически", "au_fix": "Источник поступления исправлен"});
Object.assign(D.en,{"au_assign": "Receipt assigned to a society", "au_autosplit": "Deductions calculated automatically", "au_fix": "Receipt source corrected"});
Object.assign(D.uz,{"au_split": "Ajratma hisoblandi", "au_task": "Topshiriq yopildi"});
Object.assign(D.ru,{"au_split": "Отчисления рассчитаны", "au_task": "Задача закрыта"});
Object.assign(D.en,{"au_split": "Deductions calculated", "au_task": "Task closed"});
Object.assign(D.uz,{"charterRules": "Ustav · Tartib"});
Object.assign(D.ru,{"charterRules": "Устав · Порядок"});
Object.assign(D.en,{"charterRules": "Charter · Procedure"});
// demo reset
Object.assign(D.uz,{"resetDemo": "Demo maʼlumotlarini tiklash", "resetConfirm": "Yana bosing — barcha oʻzgarishlar oʻchadi", "resetNote": "Ushbu brauzerda kiritilgan barcha oʻzgarishlar (koʻchirmalar, taqsimotlar, yopilgan oylar, jurnal) oʻchiriladi va namunaviy maʼlumotlar qayta yuklanadi.", "resetDone": "Demo maʼlumotlari tiklandi"});
Object.assign(D.ru,{"resetDemo": "Сбросить демо-данные", "resetConfirm": "Нажмите ещё раз — все изменения удалятся", "resetNote": "Все изменения, сделанные в этом браузере (выписки, распределения, закрытые месяцы, журнал), удаляются, и демо-данные загружаются заново.", "resetDone": "Демо-данные восстановлены"});
Object.assign(D.en,{"resetDemo": "Reset demo data", "resetConfirm": "Click again: all changes will be erased", "resetNote": "Every change made in this browser (statements, splits, closed months, journal) is erased and the sample data is loaded again.", "resetDone": "Demo data restored"});
// export headers and the council report
Object.assign(D.uz,{"h_time": "Vaqt", "h_kind": "Tur", "h_txn": "Tranzaksiya", "h_doc": "Hujjat", "h_members": "Aʼzolar", "h_debt": "Qarz", "h_collect": "Yigʻiluvchanlik, %", "h_fees": "Badallar", "h_alloc": "Ajratilgan", "h_pct": "Foiz", "h_order": "Topshiriqnoma", "h_late": "Kechikish (ish kuni)", "h_paidM": "Toʻlangan oylar", "h_indicator": "Koʻrsatkich", "h_value": "Qiymat", "h_societies": "Jamiyatlar", "h_toReg": "Hududga 20%", "h_toRegPaid": "Hududga oʻtkazildi", "h_toFed": "Federatsiyaga (10% + 36%)", "h_toFedPaid": "Federatsiyaga oʻtkazildi", "h_overdueN": "Muddati oʻtgan oʻtkazmalar", "h_month": "Oy", "h_fed10": "Jamiyatlardan 10%", "h_fed36": "Birlashmalardan 36%", "h_onTime": "Oʻz vaqtida, %", "h_ip": "IP", "rep_council": "Kengash uchun yillik hisobot", "sh_regions": "Hududlar", "sh_societies": "Jamiyatlar", "sh_fed": "Federatsiyaga oʻtkazmalar", "generated": "Tuzilgan", "repFormats": "Excel, CSV yoki PDF (chop etish oynasida «PDF sifatida saqlash»)"});
Object.assign(D.ru,{"h_time": "Время", "h_kind": "Тип", "h_txn": "Номер операции", "h_doc": "Документ", "h_members": "Членов", "h_debt": "Задолженность", "h_collect": "Собираемость, %", "h_fees": "Взносы", "h_alloc": "Выделено", "h_pct": "Процент", "h_order": "Платёжное поручение", "h_late": "Просрочка (раб. дней)", "h_paidM": "Оплачено месяцев", "h_indicator": "Показатель", "h_value": "Значение", "h_societies": "Обществ", "h_toReg": "Региону 20%", "h_toRegPaid": "Региону перечислено", "h_toFed": "Федерации (10% + 36%)", "h_toFedPaid": "Федерации перечислено", "h_overdueN": "Просроченных перечислений", "h_month": "Месяц", "h_fed10": "От обществ 10%", "h_fed36": "От объединений 36%", "h_onTime": "В срок, %", "h_ip": "IP", "rep_council": "Годовой отчёт для Совета", "sh_regions": "Регионы", "sh_societies": "Общества", "sh_fed": "Перечисления в Федерацию", "generated": "Сформировано", "repFormats": "Excel, CSV или PDF (в окне печати «Сохранить как PDF»)"});
Object.assign(D.en,{"h_time": "Time", "h_kind": "Type", "h_txn": "Transaction ID", "h_doc": "ID document", "h_members": "Members", "h_debt": "Debt", "h_collect": "Collection, %", "h_fees": "Dues", "h_alloc": "Allocated", "h_pct": "Percent", "h_order": "Payment order", "h_late": "Delay (working days)", "h_paidM": "Months paid", "h_indicator": "Indicator", "h_value": "Value", "h_societies": "Societies", "h_toReg": "To region 20%", "h_toRegPaid": "Paid to region", "h_toFed": "To Federation (10% + 36%)", "h_toFedPaid": "Paid to Federation", "h_overdueN": "Overdue transfers", "h_month": "Month", "h_fed10": "From societies 10%", "h_fed36": "From associations 36%", "h_onTime": "On time, %", "h_ip": "IP", "rep_council": "Annual report for the Council", "sh_regions": "Regions", "sh_societies": "Societies", "sh_fed": "Transfers to the Federation", "generated": "Generated", "repFormats": "Excel, CSV or PDF (choose “Save as PDF” in the print window)"});
// stage 2 translations: page notes and seeded audit texts
Object.assign(D.uz,{"bankDedup": "Har bir tranzaksiya identifikatori saqlanadi — bitta toʻlov ikki marta hisobga olinmaydi. Aniqlanmagan tushumlar «{u}» navbatiga tushadi.", "bankApi": "2-bosqich: bank API orqali avtomatik olish (kelishuv va xavfsizlik bahosidan soʻng).", "auditIntro": "Kim, qachon va qanday asosda oʻzgartirdi yoki tasdiqladi — yozuvlar oʻchirilmaydi.", "m3": "3 oy", "m6": "6 oy", "taxNote": "Soliqqa tortiladigan faoliyat daromadlari taqsimlashdan oldin soliqlar toʻlangan boʻlishi shart. Qoidalar oʻzgarsa, yangi versiya faqat kuchga kirgan sanadan qoʻllaniladi.", "tariffNote": "Avtomatik hisoblashda tarifning kuchga kirgan sanasi hisobga olinadi; oʻtgan davrlar qayta hisoblanmaydi.", "groupsVia": "jamiyat hisob raqami orqali", "reportDays": "Jamiyat: 5-sana · Hudud: 7-sana · Tezkor moliyaviy maʼlumot: 10-sana", "leastPriv": "Minimal zarur kirish tamoyili. Administrator moliyaviy tasdiqlash huquqiga ega emas.", "ruleVerNote": "Yangi versiya faqat kuchga kirgan sanadan qoʻllaniladi; oʻtgan davr hisob-kitoblari oʻzgarmaydi. Oʻzgartirish ikki bosqichli tasdiqdan oʻtadi.", "au_import": "Bank koʻchirmasi yuklandi", "au_confirm": "Toʻlov bank tomonidan tasdiqlandi", "au_member": "Aʼzo maʼlumoti oʻzgartirildi", "au_order": "Toʻlov topshiriqnomasi yaratildi", "au_rule": "Qoida versiyasi koʻrib chiqildi", "au_login": "Tizimga kirish", "au_register": "Reyestr yuborildi", "au_system": "tizim"});
Object.assign(D.ru,{"bankDedup": "Номер каждой операции сохраняется — один платёж не учитывается дважды. Нераспознанные поступления попадают в очередь «{u}».", "bankApi": "Этап 2: автоматическое получение выписок через API банка (после соглашения и оценки безопасности).", "auditIntro": "Кто, когда и на каком основании изменил или утвердил — записи не удаляются.", "m3": "3 мес.", "m6": "6 мес.", "taxNote": "Доходы от облагаемой налогом деятельности распределяются только после уплаты налогов. Если правила меняются, новая версия применяется только с даты вступления в силу.", "tariffNote": "Автоматический расчёт учитывает дату вступления тарифа в силу; прошлые периоды не пересчитываются.", "groupsVia": "через расчётный счёт общества", "reportDays": "Общество: до 5-го числа · Регион: до 7-го · Оперативные финансовые данные: до 10-го", "leastPriv": "Принцип минимально необходимого доступа. Администратор не может утверждать финансовые операции.", "ruleVerNote": "Новая версия применяется только с даты вступления в силу; расчёты прошлых периодов не меняются. Изменение проходит двухэтапное утверждение.", "au_import": "Загружена банковская выписка", "au_confirm": "Платёж подтверждён банком", "au_member": "Изменены данные члена", "au_order": "Создано платёжное поручение", "au_rule": "Рассмотрена версия правила", "au_login": "Вход в систему", "au_register": "Реестр отправлен", "au_system": "система"});
Object.assign(D.en,{"bankDedup": "Every transaction ID is stored, so one payment is never counted twice. Unrecognised receipts go to the «{u}» queue.", "bankApi": "Stage 2: statements fetched automatically through the bank API (after an agreement and a security review).", "auditIntro": "Who changed or approved what, when and on what basis. Entries are never deleted.", "m3": "3 mo", "m6": "6 mo", "taxNote": "Income from taxable activity is split only after its taxes are paid. When the rules change, the new version applies only from its effective date.", "tariffNote": "Automatic calculation uses the date a tariff takes effect; past periods are not recalculated.", "groupsVia": "through the society's bank account", "reportDays": "Society: by the 5th · Region: by the 7th · Quick financial data: by the 10th", "leastPriv": "Least-privilege access. The administrator cannot approve financial operations.", "ruleVerNote": "A new version applies only from its effective date; past calculations do not change. Every change needs two-step approval.", "au_import": "Bank statement uploaded", "au_confirm": "Payment confirmed by the bank", "au_member": "Member record changed", "au_order": "Payment order created", "au_rule": "Rule version reviewed", "au_login": "Sign-in", "au_register": "Register submitted", "au_system": "system"});
// review fixes: reversal, possible repeats, KPI formulas
Object.assign(D.uz,{"reverseConf": "Tasdiqni bekor qilish", "reverseHint": "Xato kiritilgan bank tasdigʻi oʻchirilmaydi: u bekor qilingan deb belgilanadi, sababi bilan jurnalga yoziladi va qarz qayta ochiladi.", "suspectN": "Ehtimoliy takror: {n} ta", "suspect": "Ehtimoliy takror: {id} bilan bir xil sana, summa, hisob va toʻlovchi", "markDup": "Takroriy deb belgilash", "au_reverse": "Bank tasdigʻi bekor qilindi", "au_markdup": "Tushum takroriy deb belgilandi", "hint_collect": "Yil boshidan bankka tushgan aʼzolik badallari ÷ shu davrda hisoblangan badallar. Homiylik va boshqa tushumlar kirmaydi.", "hint_debt": "Har bir jamiyat boʻyicha: yil boshidan hisoblangan badallar − bankka tushgan badallar (manfiy boʻlmaydi), barcha jamiyatlar yigʻindisi.", "hint_timely": "Muddati kelgan ajratmalardan oʻz vaqtida bank tasdigʻi bilan toʻliq oʻtkazilganlari ulushi. Topshiriqnoma berilgani hali toʻlov emas."});
Object.assign(D.ru,{"reverseConf": "Сторнировать подтверждение", "reverseHint": "Ошибочное подтверждение банка не удаляется: оно помечается как сторнированное, причина записывается в журнал, а долг снова открывается.", "suspectN": "Возможных повторов: {n}", "suspect": "Возможный повтор: та же дата, сумма, счёт и плательщик, что у {id}", "markDup": "Отметить как повтор", "au_reverse": "Подтверждение банка сторнировано", "au_markdup": "Поступление отмечено как повтор", "hint_collect": "Членские взносы, поступившие в банк с начала года ÷ начисленные за тот же период. Спонсорские и прочие поступления не входят.", "hint_debt": "По каждому обществу: начислено с начала года − поступило в банк (не меньше нуля), сумма по всем обществам.", "hint_timely": "Доля перечислений, у которых срок наступил и которые полностью оплачены в срок с подтверждением банка. Выданное поручение — ещё не оплата."});
Object.assign(D.en,{"reverseConf": "Reverse confirmation", "reverseHint": "A bank confirmation entered by mistake is not deleted: it is marked reversed, the reason goes to the audit log and the debt reopens.", "suspectN": "Possible repeats: {n}", "suspect": "Possible repeat: same date, amount, account and payer as {id}", "markDup": "Mark as repeat", "au_reverse": "Bank confirmation reversed", "au_markdup": "Receipt marked as repeat", "hint_collect": "Membership dues received in the bank since 1 January ÷ dues charged for the same period. Sponsorship and other receipts are excluded.", "hint_debt": "For each society: dues charged since 1 January − dues received in the bank (never below zero), summed over all societies.", "hint_timely": "Share of transfers already due that were paid in full on time with a bank confirmation. An issued payment order is not yet a payment."});
// stage 3b: deduction lines, month closing, member import, holidays, Bukhara
Object.assign(D.uz,{"deductionLine": "Ajratma satri — qayta taqsimlanmaydi", "deductionHint": "Bu satr yuqori tashkilotga oʻtkazilgan ajratmaga oʻxshaydi (badaldan allaqachon ajratilgan pul). Uni aʼzolik badali sifatida qayta taqsimlash mumkin emas: tegishli oʻtkazmani «Oʻtkazmalar» sahifasida tasdiqlang yoki boshqa tur tanlang.", "deductionNoSplit": "Ajratmani aʼzolik badali sifatida qayta taqsimlab boʻlmaydi"});
Object.assign(D.ru,{"deductionLine": "Строка отчисления — повторно не делится", "deductionHint": "Эта строка похожа на отчисление вышестоящей организации (деньги, уже выделенные из взносов). Делить её ещё раз как членский взнос нельзя: подтвердите соответствующий перевод на странице «Переводы» или выберите другой тип.", "deductionNoSplit": "Отчисление нельзя повторно делить как членский взнос"});
Object.assign(D.en,{"deductionLine": "Deduction line, not split again", "deductionHint": "This line looks like a deduction passed to a higher body (money already split from dues). It cannot be split again as membership dues: confirm the matching transfer on the Transfers page or choose another type.", "deductionNoSplit": "A deduction cannot be split again as membership dues"});
Object.assign(D.uz,{"monthOpen": "{m} hali tugamagan: oyni keyingi oyning 1-sanasidan yopish mumkin — shu kungacha tushumlar kelishi mumkin."});
Object.assign(D.ru,{"monthOpen": "{m} ещё не закончился: закрыть месяц можно с 1-го числа следующего месяца — до этого могут прийти поступления."});
Object.assign(D.en,{"monthOpen": "{m} has not ended yet: a month can be closed from the 1st of the next month, receipts may still arrive until then."});
Object.assign(D.uz,{"holidays": "Bayram va dam olish kunlari", "hol_fixed": "Bayram", "hol_movable": "Farmon / hayit", "hol_provisional": "Taxminiy — tasdiqlanishi kerak", "hol_admin": "Administrator kiritgan", "hol_transfer": "Koʻchirilgan dam olish:", "holidaysNote": "Muddatlar (3- va 5-ish kuni) shu roʻyxat boʻyicha hisoblanadi. Hayit sanalari va qoʻshimcha dam olish kunlari har yili farmon bilan eʼlon qilinadi — eʼlon qilinganda shu yerda qoʻshing yoki taxminiy sanani oʻchiring. Shanba yoki yakshanbaga toʻgʻri kelgan bayram uchun dam olish keyingi ish kuniga oʻtadi.", "storageBlocked": "Brauzer xotirasiga yozib boʻlmadi"});
Object.assign(D.ru,{"holidays": "Праздники и выходные", "hol_fixed": "Праздник", "hol_movable": "Указ / хайит", "hol_provisional": "Предварительно — нужно подтвердить", "hol_admin": "Добавлен администратором", "hol_transfer": "Перенесённый выходной:", "holidaysNote": "Сроки (3-й и 5-й рабочий день) считаются по этому списку. Даты хайитов и дополнительные выходные объявляются указом каждый год — когда объявят, добавьте их здесь или удалите предварительную дату. Если праздник выпал на субботу или воскресенье, выходной переносится на следующий рабочий день.", "storageBlocked": "Не удалось записать в память браузера"});
Object.assign(D.en,{"holidays": "Public holidays and days off", "hol_fixed": "Holiday", "hol_movable": "Decree / Hayit", "hol_provisional": "Provisional, to be confirmed", "hol_admin": "Added by administrator", "hol_transfer": "Day off moved from", "holidaysNote": "Deadlines (3rd and 5th working day) are counted from this list. Hayit dates and extra days off are announced by decree each year: add them here when announced, or delete a provisional date. A holiday falling on Saturday or Sunday moves the day off to the next working day.", "storageBlocked": "Could not write to browser storage"});
Object.assign(D.uz,{"mImport": "Roʻyxatni yuklash", "mImportHint": "Excel (.xlsx) yoki CSV fayl: birinchi qatorda ustun nomlari, keyin har bir aʼzo alohida qatorda. Ustunlar tartibi muhim emas.", "mImportNote": "* — majburiy. Jamiyat ustuni boʻlmasa, aʼzolar sizning jamiyatingizga yoziladi. Guruh raqami boʻlmasa — 1-guruhga. Badal hisoblash yuklangan oydan boshlanadi; oldingi davr qarzlari boshlangʻich qoldiq sifatida keyingi bosqichda kiritiladi. Bir xil hujjat raqami ikki marta qoʻshilmaydi.", "mTemplate": "Namuna faylni yuklab olish", "mChoose": "Faylni tanlash", "mOldXls": "Eski .xls formati: Excelda «Boshqacha saqlash → .xlsx» qiling", "mBadFile": "Faylni oʻqib boʻlmadi: .xlsx yoki .csv kerak", "mNoHeader": "Birinchi qatorda «F.I.Sh.» va «Aʼzolik hujjati» ustunlari topilmadi", "mNeedSociety": "«Jamiyat» ustuni kerak: sizga bir nechta jamiyat biriktirilgan", "mImported": "Aʼzolar qoʻshildi: {n} ta", "mr_missing": "F.I.Sh. yoki hujjat raqami yoʻq", "mr_dup": "Bu hujjat raqami reyestrda bor", "mr_society": "Jamiyat topilmadi yoki sizga biriktirilmagan", "mr_date": "Qabul sanasi notoʻgʻri yoki kelajakda", "mr_benefit": "Imtiyoz nomi tanilmadi (pensioner / nogiron / talaba)"});
Object.assign(D.ru,{"mImport": "Загрузить список", "mImportHint": "Файл Excel (.xlsx) или CSV: в первой строке названия столбцов, дальше каждый член на отдельной строке. Порядок столбцов не важен.", "mImportNote": "* — обязательно. Если нет столбца «Общество», члены записываются в ваше общество. Если нет номера группы — в 1-ю группу. Начисление взносов начинается с месяца загрузки; долги за прошлые периоды вносятся как начальный остаток на следующем этапе. Один и тот же номер документа дважды не добавляется.", "mTemplate": "Скачать образец", "mChoose": "Выбрать файл", "mOldXls": "Старый формат .xls: в Excel «Сохранить как → .xlsx»", "mBadFile": "Не удалось прочитать файл: нужен .xlsx или .csv", "mNoHeader": "В первой строке не найдены столбцы «Ф.И.О.» и «Членский документ»", "mNeedSociety": "Нужен столбец «Общество»: вам доступно несколько обществ", "mImported": "Добавлено членов: {n}", "mr_missing": "Нет Ф.И.О. или номера документа", "mr_dup": "Этот номер документа уже есть в реестре", "mr_society": "Общество не найдено или вам не доступно", "mr_date": "Дата приёма неверна или в будущем", "mr_benefit": "Льгота не распознана (пенсионер / инвалид / студент)"});
Object.assign(D.en,{"mImport": "Upload list", "mImportHint": "An Excel (.xlsx) or CSV file: column names in the first row, then one member per row. Column order does not matter.", "mImportNote": "* = required. Without a Society column the members go to your society; without a group number, to group 1. Dues are charged from the month of the upload; earlier debts are entered as opening balances in the next stage. The same document number is never added twice.", "mTemplate": "Download template", "mChoose": "Choose file", "mOldXls": "Old .xls format: in Excel use Save as → .xlsx", "mBadFile": "Could not read the file: .xlsx or .csv needed", "mNoHeader": "The first row has no Full name and Member card columns", "mNeedSociety": "A Society column is needed: you have several societies", "mImported": "Members added: {n}", "mr_missing": "Name or document number missing", "mr_dup": "This document number is already in the register", "mr_society": "Society not found or not yours", "mr_date": "Join date invalid or in the future", "mr_benefit": "Benefit not recognised (pensioner / disabled / student)"});
D.ru.app = D.en.app = D.uz.app;

let lang = 'uz';
try { lang = localStorage.getItem('fn.lang') || 'uz'; } catch (e) { /* storage blocked */ }
export const getLang = () => lang;
/** Count word in the right form: 1 строка, 2 строки, 5 строк; 1 row, 2 rows. Looks up key_one / key_few / key_many, falls back to key. */
export function tn(n, k) { const f = `${k}_${new Intl.PluralRules(lang).select(n)}`; return (D[lang] && D[lang][f]) || t(k); }
export function setLang(l) { lang = l; try { localStorage.setItem('fn.lang', l); } catch (e) { /* ignore */ } }
export function t(k, vars) {
  let s = (D[lang] && D[lang][k]) || D.uz[k] || k;
  if (vars) for (const v in vars) s = s.replace(`{${v}}`, vars[v]);
  return s;
}
const MONTH_NAMES = {
  uz: ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'],
  ru: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
export const mon = (m) => MONTH_NAMES[lang][m];
const MONTH_FULL = {
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktyabr', 'noyabr', 'dekabr'],
  ru: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
export const monFull = (m) => MONTH_FULL[lang][m];
