# InternPulse — Intern Daily Update Tracker

A full-stack MERN application that helps companies track interns' daily progress, manage tasks, monitor blockers, and provide feedback through separate Intern and Admin dashboards.

## Live Demo

- **Frontend:** - [Frontend – Live Demo](https://intern-pulse.vercel.app/)
- **Backend API:** [Health Check](https://internpulse-backend-x3bu.onrender.com/api/health)

  
## ✨ Features

- **Authentication & Authorization:** Secure JWT-based login, bcrypt password hashing, intern registration, and role-based access for Admin, Mentor, and Intern roles.
- **Intern Dashboard:** Submit daily updates, track work status, share blockers, and plan tasks for the next day.
- **Admin Dashboard:** Monitor intern activity, daily submissions, pending updates, and weekly progress.
- **Updates Management:** View updates in newest-first order, filter by intern name, date, and status.
- **Manager Feedback:** Admins can add comments and feedback to intern updates.
- **Analytics:** Visualize activity trends and submission status.
- **CSV Reports:** Export daily and weekly progress reports.

## 🛠️ Tech Stack

| Frontend | Backend | Database |
|---|---|---|
| React, Vite, CSS | Node.js, Express.js | MongoDB Atlas |

**Other Tools:** JWT, bcryptjs, Recharts, Git, GitHub, Vercel, Render.

## 📁 Project Structure

```text
InternPulse/
├── client/          # React frontend
├── server/          # Express backend
│   ├── src/
│   ├── data/
│   └── tests/
├── package.json
└── README.md
```

## ⚙️ Run Locally

**1. Clone the repository**

```bash
git clone https://github.com/Rishika321/InternPulse.git
cd InternPulse
```

**2. Install dependencies**

```bash
npm run install:all
```

**3. Configure environment variables**

Create `server/.env` using `server/.env.example` and configure:

```env
PORT=5000
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_secret_key
JWT_EXPIRES_IN=7d
STORAGE_MODE=mongodb

# Initial admin (only used when no admin exists; never overwrites an existing admin)
ADMIN_EMAIL=your_admin_email
ADMIN_PASSWORD=choose_a_strong_password
ADMIN_NAME=Your Name
```

There are no built-in or default accounts. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` once to create the
first admin (stored only as a bcrypt hash), then remove `ADMIN_PASSWORD` from the environment if you wish.
In production (Render), set all variables under **Environment**; `JWT_SECRET` is required.

**4. Start the application**

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:5000

**5. Run tests and build**

```bash
npm test
npm run build
```

## ☁️ Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render |
| Database | MongoDB Atlas |

## 🔒 Security

- Passwords are hashed using bcryptjs.
- JWT authentication protects private routes and APIs.
- Role-based authorization separates Intern and Admin access.
- Environment variables are used for sensitive configuration.

---

**Developed as a MERN stack project to simplify intern progress tracking and team reporting.**

## 👥 Roles

| Role | Can do |
|---|---|
| **Admin** | Invite mentors and interns, assign/reassign/unassign interns, enable/disable accounts, view all updates, stats, and exports. |
| **Mentor** | View updates, progress, stats, and exports for **assigned interns only**, and leave feedback on them. Cannot invite or assign. |
| **Intern** | Submit updates, and edit or delete **own** updates on the day posted (until a mentor comments); view own progress and exports. Cannot see other interns' data or change their mentor. |

Invitations are created by the admin only (Intern or Mentor). The role comes from the validated invitation,
never from the registration form, and no invitation can create an admin. Update ownership always comes from
the authenticated user; legacy updates without an owner are visible to admins only
(`node server/scripts/link-legacy-updates.js` can safely link them, dry-run by default).

## ✏️ Editing updates

- An intern can edit or delete only their own update, only on the calendar day it was posted, and only while
  no **mentor** has commented on it. Admin comments alone do not lock an update.
- "Day" means midnight to midnight in `APP_TIMEZONE` (default `Asia/Kolkata`). Client timezones are ignored.
- The API enforces this (`403` with a `code` of `EDIT_WINDOW_CLOSED` or `MENTOR_COMMENTED`; another intern's
  update returns `404`). Admins can still edit or delete any update; mentors remain read and comment only.

## 📅 One update per day

- Each intern has at most one update per calendar day in `APP_TIMEZONE`. `GET /api/updates/today` returns it
  (or `null`), and the submit page opens it for editing.
- A second `POST /api/updates` on the same day returns `409` with `code: "UPDATE_EXISTS"` and the existing
  update; nothing is created or overwritten. Edit it with `PATCH /api/updates/:id`.
- Simultaneous submissions are settled by a partial unique index in MongoDB and by the write queue in file
  storage. File storage is safe for **one server process only**.
- Historical records are not modified or removed, including days that already hold several updates.
- MongoDB tests run only when `MONGODB_TEST_URI` points at a disposable server:
  `MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm test`.

## 🔑 Passwords and login protection

- All roles can change their own password (**Change Password** in the sidebar). The new password needs at
  least 8 characters with a letter and a number. Sessions that are already signed in stay valid until expiry.
- 5 consecutive wrong passwords for an account within 15 minutes lock it for 15 minutes (`429` with
  `Retry-After`). A correct password resets the count. Wrong "current password" attempts are limited the same way.
- The counter is per account and held in server memory: it resets on restart and is not shared between
  instances. Anyone who knows an email address can lock that account for 15 minutes.

## ⚙️ Environment variables added

| Variable | Required | Purpose |
|---|---|---|
| `CORS_ORIGINS` | No | Comma-separated exact frontend origins. Replaces the defaults; wildcards are rejected. Production default: `https://intern-pulse.vercel.app`. |
| `APP_TIMEZONE` | No | IANA timezone for the same-day rule. Default `Asia/Kolkata`. |

On Render also check that `NODE_ENV=production`, `STORAGE_MODE=mongodb` (so a database outage fails loudly
instead of falling back to local files), `MONGODB_URI` and a long random `JWT_SECRET` are set.

## 🧹 Removing the old demo accounts

The first release seeded `admin@company.com`, `aarav@company.com`, `maya@company.com` and `liam@company.com`
with passwords that are public in the Git history. `server/scripts/cleanup-demo-accounts.js` disables them.
It matches email, name, role **and** a still-working public password, never a creation date.

1. Take a database backup (Atlas snapshot, or `mongodump`).
2. From `server/`, after `npm install`, set `MONGODB_URI` to the production connection string (in your shell
   or an uncommitted `server/.env`). Use the exact value from Render, including the database name.
3. Dry run, and check the printed target database and every listed account:
   ```bash
   node scripts/cleanup-demo-accounts.js
   ```
4. If `admin@company.com` is the account you actually use, **change its password in the app first**; the
   script will then leave it alone. If it is your only admin but not one you want to keep, set `ADMIN_EMAIL`,
   `ADMIN_PASSWORD` and `ADMIN_NAME` for a replacement and add `--create-admin` to the next step.
5. Apply:
   ```bash
   node scripts/cleanup-demo-accounts.js --apply
   ```
6. Sign in as your real admin, confirm the old demo credentials are rejected, then remove the connection
   string and `ADMIN_PASSWORD` from your machine.

If a seeded account's password was changed by someone you do not recognise, add
`--confirm-compromised=<email>`.

Accounts are disabled and given a random password, not deleted, so their updates remain. Before changing
anything the script writes a backup to `server/backups/` (Git-ignored; contains password hashes). To undo,
restore that account's `passwordHash` and `disabled` values from the backup file. Doing so also restores the
public password, so change it immediately.

