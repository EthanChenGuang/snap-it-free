# 隐私政策修改稿（等你批准）

状态：草稿，未上线。批准后才发布。文字按改进后的应用写成，所以要先上线 exec/privacy-fixes 分支，再上线这份文字。联系邮箱统一为 support@laoxiang.app。

## 一、改了什么（旧 → 新）

1. **范围**：旧「在威尼斯」→ 新「在意大利」。应用已支持 13 个城市。
2. **我们保存什么**：旧文只写姓名、邮箱、头像、物品、消息、收藏、通知与区域偏好 → 新增：公开的取货地点只精确到约 100 米、照片网址任何人可打开、举报、提醒关键词和城市、匹配记录、推送设备地址和密钥、浏览器名称、免打扰时段、翻译次数。
3. **其他网站的物品**：旧文没有 → 新增：我们保存 Subito 等平台的物品，文字里可能有卖家的个人信息。
4. **留在浏览器里的信息**：旧文没有 → 新增：登录 Cookie、偏好、未登录收藏、新手引导回答（一小时内有效）、页面副本。
5. **位置**：旧文没有 → 新增：打开选点地图时，只把模糊到约 100 米的点发给 OpenStreetMap。
6. **收到数据的服务**：旧文只有 Supabase、Vercel、Gemini、Stripe → 新增：Resend、OpenRouter、OpenStreetMap、OpenFreeMap、Subito 等平台的图片服务器、浏览器推送服务。Gemini 也会给其他网站的物品评分和翻译。
7. **付款（仅收费版）**：旧文没写发给 Stripe 的内容 → 新增：账户邮箱和 ID；另写明保存价格、是否到期终止、逾期时间。
8. **保存多久**：旧文没有 → 新增：你发布的物品最多展示 7 天，其他网站的最多 180 天；其余账户数据没有自动删除期限。
9. **删除账户**：旧「物品、消息、收藏及其他」→ 新增写明照片、提醒、推送地址，并清除所用浏览器中的个人数据。
10. **权利**：旧文没有 → 新增：查看、副本、更正、删除、限制或停止使用，以及向 Garante 投诉。
11. **联系方式**：旧「通过页脚的联系或常用支持渠道」→ 新「请写信至 support@laoxiang.app」。隐私政策和服务条款都改。
12. **日期**：两页的免费版和收费版都改为 2026年12月25日。发布日不同的话，要改成发布当天。

还缺一句：你的法定姓名（见 SUMMARY.md）。

## 二、中文全文（改动的段落）

### 开头（改）

ZeroDollar（「我们」）帮助用户在意大利发现与分享免费物品。本政策说明我们使用哪些个人信息、哪些服务会收到这些信息，以及你可以向我们提出哪些要求。

### 我们保存的信息（改）

账户：你的邮箱地址、语言；若使用 Google 登录，还有 Google 提供的姓名和头像。

你发布的物品：标题、描述、分类、照片、日期，以及你在地图上标记的取货地点（模糊到约 100 米）。其他人可以看到这些内容。我们会去除照片中的隐藏信息，例如拍摄地点。任何人只要有照片的网址就能打开照片，物品下架后也一样。

消息、收藏，以及你对物品的举报。

提醒：你选择的关键词、区域和城市，匹配到的物品，以及你是否打开过。

推送通知（如果你开启）：浏览器推送服务分配给这台设备的地址、两个加密密钥、浏览器和系统的名称与版本，以及语言。我们也保存你设置的免打扰时段。

中文联系助手：你的账户每天请求翻译的次数。

### 来自其他网站的物品（新增）

我们也展示其他平台（例如 Subito）上发布的免费物品，并保存其标题、描述、分类、地点、日期、链接和照片网址。卖家可能在文字中写有个人信息。如果其中有你发布的物品，可以写信到下方的邮箱联系我们。

### 留在你浏览器中的信息（新增）

你的浏览器会保存：登录 Cookie、语言、外观和筛选条件、你在地图上选择的地点、你举报过的物品、哪些消息已读、哪些提示已关闭，以及物品草稿（直到你发布或关闭标签页）。我们只为登录使用 Cookie。

未登录时的收藏保存在浏览器中，登录后会转入你的账户。你在新手引导中的回答会在登录期间保留，一小时内有效。

为应对网络不佳，浏览器还会保存公开页面和地名的副本（最多使用 24 小时），以及照片和地图的副本（最多使用一小时）。你可以在浏览器设置中删除以上全部内容。

### 你的位置（新增）

如果你允许，浏览器会把你的位置提供给应用，用于按距离排序和筛选物品。用于此目的时，位置只留在你的浏览器中。当你打开地图选择地点时，应用会先把标记的点模糊到约 100 米，再发送到我们的服务器；如果你已允许定位，这可能就是你所在的区域。我们的服务器向 OpenStreetMap (Nominatim) 查询地名，并向其发送模糊后的点和语言，但不发送你的 IP 地址、姓名、邮箱或账户 ID。只有当你用这个点发布物品时，我们才会保存模糊后的点。

### 信息用途（改）

用于身份验证、运营平台（物品、私信、收藏）、翻译物品信息并排列顺序、发送你启用的提醒，以及保障服务安全。

### 登录方式（改）

若使用 Google 登录，我们会接收对方提供的资料字段（通常为姓名、邮箱与头像），用于创建并关联你的账户。若使用邮箱登录，我们会向你的邮箱发送验证码。

### 服务提供商（改）

我们不会向第三方出售你的个人信息。以下服务会收到数据：

Supabase：登录、数据库和照片存储。Vercel：应用托管。你的浏览器会连接这两家服务，因此它们会收到你的 IP 地址。

Resend：发送登录邮件，会收到你的邮箱地址和验证码。

Google (Gemini API)，联系助手：登录后，当你在中文联系助手中点击翻译按钮时，我们会把该输入框中的文字发送给 Google (Gemini API)，由其翻译，并可能给出建议回复。这些文字可能包含个人信息，包括卖家的姓名、地址或电话。我们不会附上你的姓名、邮箱或账户 ID。我们不保存原文或译文，只记录你的账户每天请求翻译的次数。Google 按 Gemini API 附加服务条款（https://ai.google.dev/gemini-api/terms）处理这些文字。

Google (Gemini API)，物品：如果你发布物品，我们还会把标题、分类和第一张照片发送给 Google (Gemini API)，按同样的条款处理，用来评估物品的吸引力。我们用这个评分来排列首页物品的顺序。对来自其他网站的物品，我们也这样做；这些物品的标题、描述和分类还可能发送给 Google (Gemini API) 或 OpenRouter 进行翻译。

OpenStreetMap (Nominatim)：收到地图上模糊后的点，详见「你的位置」。

OpenFreeMap：你的浏览器从该服务加载地图。它会收到你的 IP 地址和你查看的地图区域。

其他平台：其物品照片直接来自这些平台的图片服务器，例如 Subito。你的浏览器会连接这些服务器，因此它们会收到你的 IP 地址。

浏览器的推送服务（如果你开启通知）：收到你的设备地址和加密后的通知。

【仅收费开启后显示】Stripe：处理订阅付款，详见「付款与订阅」。

### 付款与订阅（改，仅收费开启后显示）

如果你订阅，付款由 Stripe（Stripe Payments Europe, Limited）处理。你在 Stripe 的页面上输入银行卡和付款信息，Stripe 按其自身的隐私政策处理这些信息，我们不会看到或保存它们。我们会把你账户的邮箱地址和 ID 发送给 Stripe。我们保存 Stripe 客户和订阅标识、方案和价格、订阅状态、当前周期的结束时间、订阅是否到期终止，以及付款从何时起逾期，以便为你解锁信息。

### 信息保存多久（新增）

你发布的物品最多展示 7 天，或到你标记为已送出为止。之后我们会继续保存，直到我们清理已结束的物品或你删除账户。物品照片会保存到你删除账户为止。

来自其他网站的物品，自发布之日起最多展示 180 天。

当你在某台设备上关闭通知或退出登录时，或推送服务告知该地址已失效时，我们会删除该设备的推送地址。

其他账户数据没有自动删除期限，我们会保存到你删除这些数据或账户为止。

### 你的选择（改，免费版）

你可随时在设置中删除账户。删除后将移除我们存储的物品及其照片、消息、收藏、提醒、推送地址及其他账户数据，并清除你操作时所用浏览器中的个人数据。

### 你的选择（改，收费版）

你可随时在设置中删除账户。删除时会先取消有效的订阅，然后移除我们存储的物品及其照片、消息、收藏、提醒、推送地址、订阅记录及其他账户数据，并清除你操作时所用浏览器中的个人数据。Stripe 会按其隐私政策保留过往付款的记录。

### 你的权利（新增）

你可以要求查看你的数据、获取副本、更正或删除，也可以要求我们限制或停止使用。你可以随时在设置中关闭通知，在浏览器中关闭定位。

你也可以向意大利数据保护机构 Garante per la protezione dei dati personali（https://www.garanteprivacy.it）投诉。

### 联系我们（改）

如有隐私相关问题，或要行使你的权利，请写信至 support@laoxiang.app。

### 服务条款：联系我们（改）

如有条款相关问题，请写信至 support@laoxiang.app。

## 三、意大利语全文（改动的段落）

### Introduzione（改）

ZeroDollar («noi») aiuta le persone a trovare e condividere oggetti gratis in Italia. Questa informativa descrive quali dati personali usiamo, quali servizi li ricevono e che cosa puoi chiederci.

### Dati che conserviamo（改）

Account: il tuo indirizzo email, la lingua e, se accedi con Google, il nome e la foto profilo che Google condivide.

Annunci che pubblichi: titolo, descrizione, categoria, foto, data e il punto di ritiro che segni sulla mappa, arrotondato a circa 100 metri. Le altre persone possono vedere tutto questo. Dalle foto togliamo i dati nascosti, come il luogo dello scatto. Chi ha l’indirizzo di una foto può aprirla anche dopo la fine dell’annuncio.

Messaggi, preferiti e segnalazioni di annunci che invii.

Avvisi: le parole chiave, le zone e le città che scegli, gli annunci corrispondenti e se li hai aperti.

Notifiche, se le attivi: l’indirizzo che il servizio push del tuo browser assegna a questo dispositivo, due chiavi di cifratura, nome e versione del browser e del sistema, e la lingua. Conserviamo anche le ore di silenzio che imposti.

Assistente contatto: quante traduzioni richiede il tuo account ogni giorno.

### Annunci da altri siti（新增）

Mostriamo anche annunci gratuiti pubblicati su altri marketplace, come Subito. Ne conserviamo titolo, descrizione, categoria, luogo, data, link e indirizzo della foto. Il venditore può aver scritto dati personali nel testo. Se uno di questi annunci è tuo, puoi scriverci all’indirizzo indicato sotto.

### Che cosa resta nel tuo browser（新增）

Il tuo browser conserva i cookie di accesso, la lingua, l’aspetto e i filtri, il luogo scelto sulla mappa, gli annunci che hai segnalato, quali messaggi hai letto, quali avvertenze hai chiuso e la bozza di un annuncio finché non lo pubblichi o chiudi la scheda. Usiamo cookie solo per l’accesso.

I preferiti salvati senza account restano nel browser e passano al tuo account quando accedi. Le risposte date nell’introduzione sono conservate mentre accedi e si possono usare per un’ora.

Per i casi di connessione debole, il browser conserva anche copie di pagine pubbliche e nomi di luoghi, usate per 24 ore al massimo, e di foto e mappe, usate per un’ora al massimo. Puoi cancellare tutto questo nelle impostazioni del browser.

### La tua posizione（新增）

Se lo consenti, il browser comunica all’app la tua posizione per ordinare e filtrare gli annunci in base alla distanza. A questo scopo resta nel tuo browser. Quando apri la mappa per scegliere un luogo, l’app arrotonda il punto segnato a circa 100 metri e lo invia al nostro server. Può essere la zona in cui ti trovi, se l’hai consentito. Il nostro server chiede a OpenStreetMap (Nominatim) il nome del luogo e gli invia il punto arrotondato e la lingua, ma non il tuo indirizzo IP, nome, email o ID dell’account. Conserviamo il punto arrotondato solo se pubblichi un annuncio in quel luogo.

### Come usiamo le informazioni（改）

Per autenticarti, gestire il marketplace (annunci, messaggi, preferiti), tradurre e ordinare gli annunci, inviare avvisi che attivi e mantenere il servizio sicuro.

### Accesso（改）

Se accedi con Google, riceviamo i campi del profilo che quel provider condivide (di solito nome, email e foto profilo) per creare e collegare il tuo account. Se accedi via email, inviamo un codice al tuo indirizzo.

### Fornitori di servizi（改）

Non vendiamo i tuoi dati personali a terzi. Questi servizi ricevono dati:

Supabase: accesso, database e archiviazione delle foto. Vercel: hosting. Il tuo browser si collega a entrambi, che quindi ricevono il tuo indirizzo IP.

Resend: invia le email di accesso e riceve il tuo indirizzo email e il codice.

Google (Gemini API), assistente contatto: Quando hai effettuato l’accesso e premi un pulsante di traduzione nell’assistente contatto, inviamo il testo di quel campo a Google (Gemini API), che lo traduce e può suggerire risposte. Il testo può contenere dati personali, compresi nome, indirizzo o numero di telefono del venditore. Non vi aggiungiamo il tuo nome, la tua email o l’ID del tuo account. Non conserviamo il testo né la traduzione, ma solo quante traduzioni richiede il tuo account ogni giorno. Google tratta il testo secondo i termini di servizio aggiuntivi dell’API Gemini (https://ai.google.dev/gemini-api/terms).

Google (Gemini API), annunci: Se pubblichi un annuncio, inviamo a Google (Gemini API), alle stesse condizioni, anche il titolo, la categoria e la prima foto, per valutare quanto l’oggetto è attraente. Usiamo la valutazione per ordinare il feed. Facciamo lo stesso con gli annunci da altri siti. Titolo, descrizione e categoria di quegli annunci possono anche essere inviati a Google (Gemini API) o a OpenRouter per la traduzione.

OpenStreetMap (Nominatim): riceve il punto arrotondato della mappa, come descritto in «La tua posizione».

OpenFreeMap: il tuo browser ne carica le mappe. Riceve il tuo indirizzo IP e la parte di mappa che guardi.

Altri marketplace: le foto dei loro annunci arrivano direttamente dai loro server di immagini, come quelli di Subito. Il tuo browser si collega a questi server, che quindi ricevono il tuo indirizzo IP.

Il servizio push del tuo browser, se attivi le notifiche: riceve l’indirizzo del tuo dispositivo e la notifica cifrata.

【solo con abbonamenti attivi】Stripe: pagamenti degli abbonamenti, come descritto in «Pagamenti e abbonamenti».

### Pagamenti e abbonamenti（改，仅收费开启后显示）

Se ti abboni, il pagamento è elaborato da Stripe (Stripe Payments Europe, Limited). Inserisci i dati della carta e di pagamento sulle pagine di Stripe, che li tratta secondo la propria informativa sulla privacy. Noi non li vediamo né li conserviamo. Inviamo a Stripe l’indirizzo email e l’ID del tuo account. Conserviamo gli identificativi cliente e abbonamento di Stripe, il piano e il prezzo, lo stato dell’abbonamento, la fine del periodo in corso, se l’abbonamento termina in quella data e da quando un pagamento è in ritardo, per sbloccare gli annunci.

### Per quanto tempo conserviamo i dati（新增）

Un annuncio che pubblichi è visibile per 7 giorni al massimo, o finché non lo segni come consegnato. Poi lo conserviamo finché non eliminiamo gli annunci terminati o tu non elimini l’account. Le sue foto restano finché non elimini l’account.

Gli annunci da altri siti sono visibili per 180 giorni al massimo dalla pubblicazione.

Eliminiamo l’indirizzo push di un dispositivo quando lì disattivi le notifiche o esci dall’account, oppure quando il servizio push segnala che non funziona più.

Per gli altri dati dell’account non c’è una scadenza automatica. Li conserviamo finché non elimini quei dati o l’account.

### Le tue scelte（改，免费版）

Puoi eliminare il tuo account in qualsiasi momento in Impostazioni. L’eliminazione rimuove annunci e relative foto, messaggi, preferiti, avvisi, indirizzi push e altri dati dell’account che conserviamo. Cancella anche i tuoi dati nel browser che usi per farlo.

### Le tue scelte（改，收费版）

Puoi eliminare il tuo account in qualsiasi momento in Impostazioni. L’eliminazione annulla prima un abbonamento attivo, poi rimuove annunci e relative foto, messaggi, preferiti, avvisi, indirizzi push, dati dell’abbonamento e altri dati dell’account che conserviamo. Cancella anche i tuoi dati nel browser che usi per farlo. Stripe conserva i propri registri dei pagamenti passati secondo la sua informativa sulla privacy.

### I tuoi diritti（新增）

Puoi chiederci l’accesso ai tuoi dati, una copia, la rettifica o la cancellazione, e puoi chiederci di limitarne o interromperne l’uso. Puoi disattivare in qualsiasi momento le notifiche in Impostazioni e la posizione nel browser.

Puoi anche presentare un reclamo al Garante per la protezione dei dati personali (https://www.garanteprivacy.it).

### Contatti（改）

Per domande sulla privacy o per esercitare i tuoi diritti, scrivi a support@laoxiang.app.

### Termini di servizio: Contatti（改）

Per domande su questi termini, scrivi a support@laoxiang.app.
