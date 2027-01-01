#!/usr/bin/env python3
"""Rizqo admin page patch: baki khata removal + questions tab + featured photo + user address/map + shared styles."""
import re, sys

P = '/home/z/my-project/Rizqo/src/app/admin/page.tsx'
src = open(P, encoding='utf-8').read()
n = 0

def sub(pattern, repl, count=1, flags=0):
    global src, n
    new, k = re.subn(pattern, repl, src, count=count, flags=flags)
    if k != count:
        print(f'FAIL ({k}/{count}): {pattern[:70]}')
        sys.exit(1)
    src = new
    n += k

# R1 — imports
sub(r"import \{ useLiveSync \} from '@/lib/realtime'",
    "import { useLiveSync } from '@/lib/realtime'\n"
    "import { btnPrimary, btnSecondary, inputCls } from '@/components/ui/styles'\n"
    "import { MapPicker, reverseGeocode } from '@/components/shop/MapPicker'")

# R2 — style constants -> shared aliases
sub(r"const btn = 'rounded-lg bg-teal-600 px-3 py-1\.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40'\n"
    r"const btn2 = 'rounded-lg border border-neutral-300 px-3 py-1\.5 text-xs font-medium hover:bg-neutral-100'\n"
    r"const input = 'rounded-lg border border-neutral-300 px-2\.5 py-1\.5 text-sm'",
    "// শেয়ার্ড UI স্টাইল — সব প্যানেলে এক লুক (components/ui/styles.ts)\n"
    "const btn = btnPrimary\n"
    "const btn2 = btnSecondary\n"
    "const input = inputCls")

# R3 — tab union type
sub(r"useState<'orders' \| 'products' \| 'reviews' \| 'demand' \| 'push' \| 'due' \| 'audit' \| 'reports' \| 'categories' \| 'users' \| 'zones' \| 'coupons' \| 'banners'>\('orders'\)",
    "useState<'orders' | 'products' | 'reviews' | 'questions' | 'demand' | 'push' | 'audit' | 'reports' | 'categories' | 'users' | 'zones' | 'coupons' | 'banners'>('orders')")

# R4 — DueEntry interface -> AdminQuestionRow
sub(r"interface DueEntry \{\n"
    r"  id: string; amount: string; paidAmount: string; status: string; createdAt: string\n"
    r"  customer\?: \{ name\?: string; phone\?: string; dueBalance\?: string; creditLimit\?: string \}\n"
    r"  order\?: \{ orderNo\?: string; total\?: string \} \| null\n"
    r"\}",
    "interface AdminQuestionRow {\n"
    "  id: string; question: string; answer: string | null; isActive: boolean; createdAt: string\n"
    "  answeredAt: string | null\n"
    "  product: { id: string; title: string; slug: string }\n"
    "  user: { name: string | null; phone: string }\n"
    "  answeredBy?: { name: string | null; role: string } | null\n"
    "}")

# R5 — UserRow
sub(r"referralCode\?: string; creditLimit: string; dueBalance: string; totalSaved: string;",
    "referralCode?: string; address?: string | null; addressLat?: number | null; addressLng?: number | null; totalSaved: string;")

# R6 — dueEntries state -> adminQuestions
sub(r"const \[dueEntries, setDueEntries\] = useState<DueEntry\[\]>\(\[\]\)",
    "const [adminQuestions, setAdminQuestions] = useState<AdminQuestionRow[]>([])")

# R7 — prodForm featuredImage
sub(r"stockQty: '0', images: \[\] as string\[\] \}\)",
    "stockQty: '0', images: [] as string[], featuredImage: '' })")

# R8 — creditEdit state remove
sub(r"  const \[creditEdit, setCreditEdit\] = useState<\{ id: string; value: string \} \| null>\(null\)\n", "")

# R9 — editUser state
sub(r"const \[editUser, setEditUser\] = useState<\{ id: string; name: string; phone: string \} \| null>\(null\)",
    "const [editUser, setEditUser] = useState<{ id: string; name: string; phone: string; address: string; addressLat: number; addressLng: number } | null>(null)")

# R10 — newUser state
sub(r"const \[newUser, setNewUser\] = useState\(\{ name: '', phone: '', password: '', role: 'rider', creditLimit: '0' \}\)",
    "const [newUser, setNewUser] = useState({ name: '', phone: '', password: '', role: 'rider', address: '', addressLat: 23.7808, addressLng: 90.2794 })")

# R11 — settleDue + loadDue removal
sub(r"  const settleDue = async \(entryId: string\) => \{.*?\n  \}\n\n  const loadDue = useCallback\(async \(\) => \{.*?\n  \}, \[\]\)\n",
    "", flags=re.S)

# R12 — tabLoader add questions
sub(r"zones: loadZones, coupons: loadCoupons, banners: loadBanners, reviews: loadReviews,",
    "zones: loadZones, coupons: loadCoupons, banners: loadBanners, reviews: loadReviews, questions: loadQuestions,")

# R13 — loadQuestions + handlers before loadReviews
sub(r"  function loadReviews\(\): void \{",
    "  /** Q&A — লিস্ট (উত্তর/লুকান) */\n"
    "  function loadQuestions(): void {\n"
    "    apiFetch<{ questions: AdminQuestionRow[] }>('/api/admin/questions?includeInactive=1')\n"
    "      .then((r) => setAdminQuestions(r.questions ?? []))\n"
    "      .catch(() => setAdminQuestions([]))\n"
    "  }\n"
    "\n"
    "  /** স্টাফ/অ্যাডমিন উত্তর দেওয়া */\n"
    "  async function answerQuestion(id: string): Promise<void> {\n"
    "    const q = adminQuestions.find((x) => x.id === id)\n"
    "    if (!q) return\n"
    "    const answer = window.prompt('উত্তর লিখুন:', q.answer ?? '')\n"
    "    if (!answer || !answer.trim()) return\n"
    "    try {\n"
    "      await apiFetch('/api/admin/questions', { method: 'PATCH', body: { id, answer: answer.trim() } })\n"
    "      setMsg('উত্তর দেওয়া হয়েছে ✔')\n"
    "      loadQuestions()\n"
    "    } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }\n"
    "    setTimeout(() => setMsg(null), 2500)\n"
    "  }\n"
    "\n"
    "  /** প্রশ্ন লুকান/দেখান — লুকালে শুধু প্রশ্নকর্তা নিজে দেখবে */\n"
    "  async function toggleQuestion(id: string, isActive: boolean): Promise<void> {\n"
    "    try {\n"
    "      await apiFetch('/api/admin/questions', { method: 'PATCH', body: { id, isActive } })\n"
    "      setMsg(isActive ? 'প্রশ্ন দৃশ্যমান করা হয়েছে ✔' : 'প্রশ্ন লুকানো হয়েছে — শুধু প্রশ্নকর্তা নিজে দেখবে')\n"
    "      loadQuestions()\n"
    "    } catch (e) { setMsg(e instanceof ApiError ? e.message : 'ব্যর্থ') }\n"
    "    setTimeout(() => setMsg(null), 2500)\n"
    "  }\n"
    "\n"
    "  /** নতুন ইউজার — ম্যাপ পিকার থেকে ঠিকানা */\n"
    "  const pickNewUserPoint = async (p: { lat: number; lng: number }): Promise<void> => {\n"
    "    setNewUser((f) => ({ ...f, addressLat: p.lat, addressLng: p.lng }))\n"
    "    const name = await reverseGeocode(p.lat, p.lng)\n"
    "    if (name) setNewUser((f) => ({ ...f, address: name }))\n"
    "  }\n"
    "\n"
    "  /** ইউজার এডিট — ম্যাপ পিকার থেকে ঠিকানা */\n"
    "  const pickEditUserPoint = async (p: { lat: number; lng: number }): Promise<void> => {\n"
    "    setEditUser((f) => (f ? { ...f, addressLat: p.lat, addressLng: p.lng } : f))\n"
    "    const name = await reverseGeocode(p.lat, p.lng)\n"
    "    if (name) setEditUser((f) => (f ? { ...f, address: name } : f))\n"
    "  }\n"
    "\n"
    "  function loadReviews(): void {")

# R14 — useLiveSync due branch
sub(r"    if \(t === 'due'\) void loadDue\(\)\n"
    r"    else if \(t === 'audit'\) void loadAudit\(\)\n"
    r"    else if \(t === 'users'\) void loadUsers\(searchRoleRef\.current\.search, searchRoleRef\.current\.role\)\n"
    r"    else if \(t === 'categories'\) void loadCats\(\)",
    "    if (t === 'audit') void loadAudit()\n"
    "    else if (t === 'users') void loadUsers(searchRoleRef.current.search, searchRoleRef.current.role)\n"
    "    else if (t === 'categories') void loadCats()\n"
    "    else if (t === 'questions') void loadQuestions()")

# R15 — tab buttons: remove due, add questions
sub(r"\['due', '[^']+'\], ", "")
sub(r"(\['reviews', '[^']+'\], )", r"\1['questions', 'প্রশ্নোত্তর'], ")

# R16 — tab click handler
sub(r"if \(k === 'due'\) void loadDue\(\); ", "if (k === 'questions') void loadQuestions(); ")

# R17 — due tab JSX block removal
sub(r"      \{tab === 'due' && \(\n.*?\n      \)\}\n\n      \{tab === 'audit' && \(",
    "      {tab === 'audit' && (", flags=re.S)

# R18 — questions tab UI before demand
questions_ui = (
    "      {/* প্রশ্নোত্তর মডারেশন — স্টাফ/অ্যাডমিন উত্তর + লুকান */}\n"
    "      {tab === 'questions' && (\n"
    "        <div className=\"space-y-3\">\n"
    "          <p className=\"text-sm text-neutral-500\">কাস্টমারদের প্রশ্নের উত্তর দিন — লুকালে শুধু প্রশ্নকর্তা নিজে দেখবে, অন্য কাস্টমার দেখবে না।</p>\n"
    "          {adminQuestions.length === 0 && (\n"
    "            <div className=\"rounded-xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500\">এখনো কোনো প্রশ্ন নেই</div>\n"
    "          )}\n"
    "          {adminQuestions.map((q) => (\n"
    "            <article key={q.id} className={`rounded-xl border bg-white p-4 shadow-sm ${q.isActive ? 'border-neutral-200' : 'border-red-200 bg-red-50/40'}`}>\n"
    "              <div className=\"flex flex-wrap items-start justify-between gap-2\">\n"
    "                <div className=\"min-w-0 flex-1\">\n"
    "                  <p className=\"text-sm font-semibold\">\n"
    "                    {q.product?.title ?? 'প্রোডাক্ট'}\n"
    "                    {!q.isActive && <span className=\"ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600\">লুকানো — শুধু প্রশ্নকর্তা দেখছে</span>}\n"
    "                  </p>\n"
    "                  <p className=\"mt-1 text-sm text-neutral-700\">প্রশ্ন: {q.question}</p>\n"
    "                  <p className=\"mt-0.5 text-xs text-neutral-400\">{q.user?.name ?? '—'} ({q.user?.phone}) · {new Date(q.createdAt).toLocaleDateString('bn-BD')}</p>\n"
    "                  {q.answer ? (\n"
    "                    <p className=\"mt-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800\">\n"
    "                      <b>উত্তর{q.answeredBy?.name ? ` — ${q.answeredBy.name} (${q.answeredBy.role})` : ''}:</b> {q.answer}\n"
    "                    </p>\n"
    "                  ) : (\n"
    "                    <p className=\"mt-2 text-xs font-semibold text-amber-600\">⏳ উত্তর দেওয়া হয়নি</p>\n"
    "                  )}\n"
    "                </div>\n"
    "                <div className=\"flex gap-1.5\">\n"
    "                  <button className={btn} onClick={() => void answerQuestion(q.id)}>{q.answer ? 'উত্তর বদলান' : 'উত্তর দিন'}</button>\n"
    "                  {q.isActive ? (\n"
    "                    <button className={btn2} onClick={() => void toggleQuestion(q.id, false)}>লুকান</button>\n"
    "                  ) : (\n"
    "                    <button className={btn2} onClick={() => void toggleQuestion(q.id, true)}>দেখান</button>\n"
    "                  )}\n"
    "                </div>\n"
    "              </div>\n"
    "            </article>\n"
    "          ))}\n"
    "        </div>\n"
    "      )}\n"
    "\n"
    "      {tab === 'demand' && (")
sub(r"      \{tab === 'demand' && \(", questions_ui.replace('\\', '\\\\'))

# R19a — thumbnail span opener (featured ring)
sub(r"\{prodForm\.images\.map\(\(url, i\) => \(\n                      <span key=\{url\} className=\"relative\">",
    "{prodForm.images.map((url, i) => (\n"
    "                      <span key={url} className={`relative ${prodForm.featuredImage === url ? 'rounded-md ring-2 ring-teal-500' : ''}`}>")

# R19b — star button before delete button
sub(r"                        <button\n"
    r"                          onClick=\{\(\) => setProdForm\(\(f\) => \(\{ \.\.\.f, images: f\.images\.filter\(\(u\) => u !== url\) \}\)\)\}\n"
    r"                          className=\"absolute -right-1\.5 -top-1\.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-\[10px\] text-white\"",
    "                        <button\n"
    "                          onClick={() => setProdForm((f) => ({ ...f, featuredImage: url }))}\n"
    "                          title={prodForm.featuredImage === url ? 'এটাই ফিচার্ড ছবি' : 'ফিচার্ড (কভার) ছবি বানান'}\n"
    "                          className={`absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${prodForm.featuredImage === url ? 'bg-teal-600 text-white' : 'bg-white text-neutral-400 shadow hover:bg-amber-50 hover:text-amber-500'}`}\n"
    "                          aria-label=\"ফিচার্ড ছবি বানান\"\n"
    "                        >★</button>\n"
    "                        <button\n"
    "                          onClick={() => setProdForm((f) => ({ ...f, images: f.images.filter((u) => u !== url), ...(f.featuredImage === url ? { featuredImage: '' } : {}) }))}\n"
    "                          className=\"absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] text-white\"")

# R20 — product submit featuredImage
sub(r"\.\.\.\(prodForm\.images\.length \? \{ imagesJson: prodForm\.images \} : \{\}\),",
    "...(prodForm.images.length ? { imagesJson: prodForm.images, ...(prodForm.featuredImage && prodForm.images.includes(prodForm.featuredImage) ? { featuredImage: prodForm.featuredImage } : {}) } : {}),")

# R21 — product form reset
sub(r"stockQty: '0', images: \[\] \}\)",
    "stockQty: '0', images: [], featuredImage: '' })")

# R22 — new user form: creditLimit input -> address + map
sub(r"                    </select>\n                    <input className=\{input\} placeholder=\"[^\"]*\" inputMode=\"numeric\" value=\{newUser\.creditLimit\} onChange=\{\(e\) => setNewUser\(\{ \.\.\.newUser, creditLimit: e\.target\.value \}\)\} />",
    "                    </select>\n"
    "                    <input className={input} placeholder=\"ঠিকানা (ম্যাপ থেকে অটো আসবে)\" value={newUser.address} onChange={(e) => setNewUser({ ...newUser, address: e.target.value })} />\n"
    "                    <MapPicker lat={newUser.addressLat} lng={newUser.addressLng} onPick={(p) => void pickNewUserPoint(p)} height={200} />")

# R23 — new user POST body
sub(r"await apiFetch\('/api/admin/users', \{ body: \{ name: newUser\.name, phone: newUser\.phone, password: newUser\.password, role: newUser\.role, creditLimit: Number\(newUser\.creditLimit\) \|\| 0 \} \}\)",
    "await apiFetch('/api/admin/users', { body: { name: newUser.name, phone: newUser.phone, password: newUser.password, role: newUser.role, ...(newUser.address ? { address: newUser.address } : {}), addressLat: newUser.addressLat, addressLng: newUser.addressLng } })")

# R24 — new user reset
sub(r"setNewUser\(\{ name: '', phone: '', password: '', role: 'rider', creditLimit: '0' \}\)",
    "setNewUser({ name: '', phone: '', password: '', role: 'rider', address: '', addressLat: 23.7808, addressLng: 90.2794 })")

# R25 — users table header: drop বাকি/সীমা column
sub(r"\{canSeePass && <th className=\"p-3\">[^<]*</th>\}<th className=\"p-3\">[^<]*</th><th className=\"p-3\">[^<]*</th><th className=\"p-3\">[^<]*</th><th className=\"p-3\">[^<]*</th><th className=\"p-3\">[^<]*</th></tr></thead>",
    "{canSeePass && <th className=\"p-3\">পাসওয়ার্ড</th>}<th className=\"p-3\">রোল</th><th className=\"p-3\">ওয়ালেট</th><th className=\"p-3\">ঠিকানা</th><th className=\"p-3\">অবস্থা</th><th className=\"p-3\">অ্যাকশন</th></tr></thead>")

# R26 — credit cell -> address map link cell
sub(r"                    <td className=\"p-3 text-xs\">\n"
    r"                      \{creditEdit\?\.id === u\.id \? \(\n"
    r".*?\n"
    r"                      \)\}\n"
    r"                    </td>",
    "                    <td className=\"p-3 text-xs\">\n"
    "                      {u.addressLat != null && u.addressLng != null\n"
    "                        ? <a className=\"underline\" href={`https://www.google.com/maps?q=${u.addressLat},${u.addressLng}`} target=\"_blank\" rel=\"noreferrer\">ম্যাপ</a>\n"
    "                        : <span className=\"text-neutral-400\">—</span>}\n"
    "                    </td>", flags=re.S)

# R27a — edit-user open button carries address
sub(r"onClick=\{\(\) => setEditUser\(\{ id: u\.id, name: u\.name, phone: u\.phone \}\)\}",
    "onClick={() => setEditUser({ id: u.id, name: u.name, phone: u.phone, address: u.address ?? '', addressLat: u.addressLat ?? 23.7808, addressLng: u.addressLng ?? 90.2794 })}")

# R27b — edit modal: address + map after phone input
sub(r"<input className=\{\`\$\{input\} w-36 text-xs\`\} value=\{editUser\.phone\} onChange=\{\(e\) => setEditUser\(\{ \.\.\.editUser, phone: e\.target\.value \}\)\} />",
    "<input className={`${input} w-36 text-xs`} value={editUser.phone} onChange={(e) => setEditUser({ ...editUser, phone: e.target.value })} />\n"
    "                          <textarea className={`${input} w-52 text-xs`} rows={2} placeholder=\"ঠিকানা (ম্যাপ থেকে অটো)\" value={editUser.address} onChange={(e) => setEditUser({ ...editUser, address: e.target.value })} />\n"
    "                          <MapPicker lat={editUser.addressLat} lng={editUser.addressLng} onPick={(p) => void pickEditUserPoint(p)} height={180} />")

# R27c — edit save PATCH body
sub(r"\{ id: u\.id, action: 'edit', name: editUser\.name, phone: editUser\.phone \}",
    "{ id: u.id, action: 'edit', name: editUser.name, phone: editUser.phone, address: editUser.address, addressLat: editUser.addressLat, addressLng: editUser.addressLng }")

open(P, 'w', encoding='utf-8').write(src)
print(f'OK — {n} replacements applied')
