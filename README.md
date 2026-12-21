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
| **Intern** | Submit, edit, and delete **own** updates; view own progress and exports. Cannot see other interns' data or change their mentor. |

Invitations are created by the admin only (Intern or Mentor). The role comes from the validated invitation,
never from the registration form, and no invitation can create an admin. Update ownership always comes from
the authenticated user; legacy updates without an owner are visible to admins only
(`node server/scripts/link-legacy-updates.js` can safely link them, dry-run by default).
