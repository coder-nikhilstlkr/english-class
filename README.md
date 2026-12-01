# English Class

A small teacher ↔ student website for teaching spoken English to a Marathi-medium learner.

- **Lessons** — Marathi ↔ English phrases with tips, a 🔊 read-aloud button, and a flashcard practice mode.
- **Tests & scores** — multiple choice, fill-in-the-blank and Marathi → English translation. Auto-marked; every attempt is saved. The teacher can override marking and leave a note.
- **Live session** — both open the same class: the teacher sends a sentence or question, the student answers on her screen, and the teacher replies 👍 / "Try again" in real time.
- Comes with a ready-made **Lesson 1: Introducing yourself** and **Test 1** (one click to add).

It's a static site (HTML/CSS/JS, no build step) that is hosted on **GitHub Pages**. Data, logins and live sync come from **Supabase** (free tier).

---

## Setup (about 15 minutes)

### 1. Supabase
1. Create a free project at <https://supabase.com> (pick the Mumbai region).
2. **SQL Editor → New query**, then paste in all of `supabase/schema.sql` and click **Run**.
3. **Authentication → Sign In / Providers → Email**: turn **off** "Confirm email". This lets you and the student sign in immediately without an email confirmation. You can leave it on if you prefer.
4. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key**.

### 2. Configure
Paste those two values into `config.js`. The anon key is meant to be public. The database rules in `schema.sql` keep each class private to its teacher and students.

### 3. GitHub Pages
```bash
git init && git add . && git commit -m "English Class"
git branch -M main
git remote add origin https://github.com/<you>/english-class.git
git push -u origin main
```
Then go to **Repo → Settings → Pages → Source: Deploy from a branch → main / (root)**. The site will be live at `https://<you>.github.io/english-class/`.

Finally, in Supabase go to **Authentication → URL Configuration** and set the Site URL to that address.

### 4. Use it
1. **Teacher:** create an account and choose **Teacher**, then create a class. You'll get a 6-letter **class code**. Click **Add starter Lesson 1 + Test 1**.
2. **Student:** create an account and choose **Student**, tap **Join a class** and enter the code. (You can create her account for her on her phone.)
3. To let the student see a test, open **Tests → Edit** and tick **Published**.
4. For a live class, both tap **Live session** on the class page.

---

## Notes
- The read-aloud feature uses the browser's built-in voices. Chrome on Android sounds best; pick an English (India) voice if your phone has one.
- Auto-marking ignores capital letters and punctuation. For typed answers, separate acceptable alternatives with `|`, for example `I'm fine|I am fine`.
- Scores are calculated in the student's browser. That's fine for a personal class, but it isn't tamper-proof. The teacher sees every answer and can re-mark it.
- Files: `index.html`, `styles.css`, `app.js` (the whole app), `config.js` (your keys), `supabase/schema.sql` (database and security rules).
