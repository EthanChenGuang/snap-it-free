# Part C: designs for the onboarding funnel and the marketing opt-in

Designed on `main` 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000. Plan: `PLAN.md` at f74898ecd06e8e5f5bae672b47d414593b44517f. Designs only; no product code was changed.
Start with `overview-zh.jpg` (for the owner, Chinese, phone width).

## 1. Stitch

The project in `HANDOFF.md` (9058658661756179433) refuses the key of the cloud environment: "The caller does not have permission". The orchestrator allowed one new project instead.

| Item | Id |
|---|---|
| Project "ZeroDollar" | `14038585397397220117` |
| Design system "ZeroDollar App" (from `DESIGN.md`, `globals.css`, `theme-dark.css`) | `assets/2059329050406865909` |
| Design system "Lagoon Pop onboarding" (from `pop-theme.ts`) | `assets/15074383892448311231` |
| Screen 1, account step | `922a19d1f765470db079fc85874e898e` |
| Screen 2, Settings | `d24431bc12a2407083b0d7459f8869c1` |
| Screen 3, admin page | `1b98db647b064fe6b9795e10da15c947` |
| Screen 4, privacy page | `a3ec526726fa45b0825b63bd522c144d` (Stitch files it as desktop; the design is 390 px wide) |

How they were made: Stitch generated each screen. Each was then rebuilt with today's components and styles in a throwaway copy of the app, corrected, and written back to the same Stitch screen (zh, 390 px, light). The images here come from that copy, with a fake account and fake data. Other languages, 360 px, dark mode and the states exist only as images.

Corrected after Stitch: buttons, borders, spacing and texts that differed from the app; error margins in the admin page that did not follow the plan; missing "went on" numbers; invented notes; the privacy page drawn on a desktop canvas.

## 2. Images

| File | Content |
|---|---|
| `overview-zh.jpg` | All four, for the owner |
| `1-account.jpg`, `1-account-states.jpg` | zh, en, it at 360 and 390; today, ticked, agreed, failed, short phone |
| `2-settings-light.jpg`, `2-settings-dark.jpg`, `2-settings-states.jpg` | same sizes; on, saving, failed, not readable |
| `3-admin.jpg`, `3-admin-states.jpg`, `3-admin-desktop.jpg` | 360 and 390, light and dark; 7 days, empty, loading, failed, warning, link on `/admin`; 1280 px |
| `4-privacy-light.jpg`, `4-privacy-dark.jpg`, `4-privacy-states.jpg` | same sizes; off, failed, browser signal |

## 3. Texts

The consent text, the statistics text and the switch label are the plan's section 7, word for word. The consent text is shown in two parts, split after the first sentence; joined, they are the plan's text. Store and hash the joined text.

**New short texts, not in the plan. The owner must approve them; no native reader has checked them:**

| Use | en | it | zh |
|---|---|---|---|
| Settings section | Email | Email | 邮件 |
| Settings, save failed | Could not save your choice — try again | Impossibile salvare la scelta — riprova | 无法保存你的选择 — 请重试 |
| Settings, not readable (with the existing "Retry" text on a button) | Could not load your choice | Impossibile caricare la scelta | 无法加载你的选择 |
| Onboarding, save failed | Your email choice was not saved. You can switch emails on in Settings. | La scelta sulle email non è stata salvata. Puoi attivarle dalle Impostazioni. | 邮件选项没有保存，可以在设置里打开。 |
| Privacy section title | Introduction statistics | Statistiche sull’introduzione | 新手引导统计 |
| Privacy, save failed | Could not save your choice in this browser | Impossibile salvare la scelta in questo browser | 无法在这个浏览器里保存你的选择 |
| Privacy, browser signal | Your browser asks not to be counted, so we do not count you. | Il tuo browser chiede di non essere conteggiato, quindi non ti contiamo. | 你的浏览器已要求不被统计，所以我们不会统计。 |

Still without a text: the limit of 10 grants a day. The admin texts are in the images; all of them, including the step names, are proposals.

## 4. Screen 1: account step, signed in (part E)

- **Where:** last item of the scrolling part of `AccountStep`, below `SwitchAccountButton`. The footer keeps only Continue. Being last, a late answer about an earlier consent moves nothing else.
- **Box:** `<label>` around the whole row, so all of it is the touch area. `mt-space-xs flex items-start gap-space-sm rounded-2xl border-2 border-[#1A1A2E]/20 bg-white/60 p-3`. Quieter than the cards above on purpose: no ink border, no shadow.
- **Checkbox:** native, `h-6 w-6 shrink-0 accent-[#00A6A6]`. Text 14px / 1.45 in ink, second part 13px in `#4A4A5E`, `text-pretty`.
- `SwitchAccountButton` gets `min-h-11 mt-space-xs` (today `min-h-9 mt-space-sm`).
- Light only, like the whole overlay.

| State | Behaviour |
|---|---|
| Earlier consent not known yet, or not readable | No box. Continue works |
| Not agreed | Box, always unticked |
| Already agreed | No box, nothing is sent |
| Continue, unticked | Next step, nothing is sent |
| Continue, ticked | Next step at once; save in the background. No waiting state |
| Save failed | The existing `toast` on the next step |

**Two problems with the toast today:** its viewport is `z-[100]` and the overlay is `z-[150]`, so it would be hidden behind the onboarding (the sign-out error of `SwitchAccountButton` has the same problem). Raise it to `z-[160]`, as in the images. It also closes after 2.5 s, too short for this sentence: allow about 6 s.

**Remove:** the old box in the signed-out view (`copy.optIn`), `persistOptIn` and the key `shoumanwu_marketing_optin`.

**Fit:** at 360 x 740 the whole box is visible in all three languages; en scrolls by 8 px of empty space. At 360 x 640 in Italian the person has to scroll to see it. That is acceptable, because the box is optional and unticked.

## 5. Screen 2: Settings (part E)

- New `MarketingEmailsSection` in `SettingsPageClient`, directly after `NotificationsSection`. Wrap it in `perPerson`, like its neighbour.
- `SettingsSectionTitle`, `SettingsGroupCard`, one row `flex items-center justify-between gap-4 p-4`, `SettingsToggle`. First part `text-body-md font-medium`, second part `mt-1 text-label-sm text-secondary`. The switch's `aria-label` is the full text.
- **Signed out:** the section is not shown; the choice belongs to an account.
- **`SettingsToggle` is 31 px high today.** Add `min-h-11` to its label: a 44 px touch area, with no visible change in the existing rows.

| State | Behaviour |
|---|---|
| Loading | Switch off and disabled (50 % opacity, existing style) |
| Saving | Switch moves at once and is locked until the answer |
| Save failed | Switch goes back to the stored value; red line, `role="alert"` |
| No answer | Read the stored value again and show that, like quiet hours do |
| Not readable | Red line and a Retry button (`Button` `sm` `secondary`, `min-h-11`) in place of the switch. A dead switch would block withdrawal |
| Preview, `stored: false` | Switch goes back to off |

## 6. Screen 3: admin page (part D)

- Route `/admin/onboarding`, Chinese. Nav entry `{ key: 'onboarding', icon: 'conversion_path' }` after `billing`.
- **Link on `/admin`:** `AdminShell` hides its sidebar below `md` and has no phone menu. Add a full-width link row under the page header of `DashboardClient`, at least 56 px high.
- Reuse `billing-console`, `dashboard-page-header`, `billing-panel` (`!p-4` below `md`; the `!` is needed because these classes are not in a Tailwind layer), `dashboard-metric-link`, `dashboard-metric-action`. Warnings use the amber style of `ThresholdAlertBanner`.
- Segmented controls: container `rounded-xl bg-[#f3f4f6] p-1`, buttons `min-h-11`, active `#1d1d1f` with white text, `aria-pressed`. Side by side from `md`.
- Order: header, period and mode, dates and version, warnings, days left out, summary, steps, limits.
- **Remove every "示例数据" tag in the real page.** They mark the sample figures of this design.

Rules shown:

| Item | Rule |
|---|---|
| Unit | 次, explained once as 次打开. Never 人 |
| Bar | Reached, as a share of starts |
| Left | 1 to 9: "少于 10 次", without percentage and without "继续" |
| Percentage | Only from 100 runs reaching the step |
| Margin | `round(98 / √reached)` percentage points; gives the plan's ±10, ±9 and ±5 |
| "稍后再说" | `finished_guest`, own number at the account step; neither left nor went on |
| Days left out | Date, reason, button "计入"; after that "排除" |
| Goal | Runs reaching the account step against 400, included days only |
| More out than in | Warning; "离开 —" at that step |

- **Do not show a total of all exits.** With one hidden count, the total minus the visible ones reveals it. Starts minus ends gives the same total, so one hidden count can still be worked out. The page is for the operator only, who can also read the raw table; part D should decide whether to hide a second step.
- Paid mode adds the step 付费页 after 提醒 and replaces the ends; it is not drawn. With more than one flow version, the version text becomes a select; not drawn.
- The two sample data sets add up: starts = exits + ends.
- **Dark mode:** the `dashboard-*` and `billing-*` classes have fixed light colours, so today's admin pages have dark titles on a dark page in dark mode. The dark design here uses the tokens of `theme-dark.css`: card `surface-container-lowest`, border `outline-variant`, text `on-surface`, second text `secondary`, active button `primary` / `on-primary`; amber `#3a2f14` / `#6b5520` / `#ffe2a0`. Limit these rules to the new page. The other admin pages are a separate task.

## 7. Screen 4: privacy page (part F)

- `LegalSection` gets an optional `control?: React.ReactNode`, drawn under the text. Nothing changes for the Terms page.
- New section after "Service providers" (after "Payments" in paid builds), before "Your choices".
- Card: `SettingsGroupCard className="mb-0 mt-space-md"`, one row as in Settings, with `SettingsToggle`.
- Use `readFunnelOptOut` and `writeFunnelOptOut` from `lib/analytics/onboarding-funnel-opt-out.ts`. Read after mount: the server cannot know the choice, and a different first render causes a hydration error.

| State | Behaviour |
|---|---|
| Not switched off | On. This is an opt-out, so on is the start value; the lawyer must confirm it |
| Switched off | Off, key stored |
| Save failed | Switch stays as it was; red line |
| Storage not readable | Off and disabled; the counter does not count then either |
| Do Not Track or Global Privacy Control | Off and disabled, with the grey sentence |

The section on marketing emails has text only, so it is not drawn.

## 8. Checked

- No page is wider than the screen at 360 and 390 px, in zh, en and it; no text is cut off.
- New controls are at least 44 px high. Older small controls next to them (sign out 32 px, delete account 38 px, admin header icons 42 px) were left as they are.
- Account step and Settings were compared with today's app rendered the same way: only the new parts differ, apart from the small spacing and touch-area changes above.

## 9. Not checked

- Real phones, screen readers, large system text, and contrast with a tool.
- `/admin` with real data; the paid mode; more than one version.
- Italian and Chinese by a native reader; any text by the lawyer.
- The images use Noto Sans CJK for Chinese. iPhones use PingFang, so line breaks can differ slightly.
