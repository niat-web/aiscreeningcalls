# 🎙️ Voice Screening Platform (NxtWave Screening)

<div align="center">

[![Node.js Version](https://img.shields.io/badge/Node.js-18+-brightgreen?style=flat-square&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Latest-green?style=flat-square&logo=mongodb)](https://www.mongodb.com/)
[![React](https://img.shields.io/badge/React-18.3-61dafb?style=flat-square&logo=react)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-black?style=flat-square&logo=express)](https://expressjs.com/)
[![Redis](https://img.shields.io/badge/Redis-Latest-dc382d?style=flat-square&logo=redis)](https://redis.io/)

## 🚀 Enterprise AI Voice Screening Platform

Multi-tenant, production-ready platform for automated candidate screening, lead qualification, and customer surveys. Optimized for India outbound calling with 10+ LLM and telephony provider integrations.

**[🌐 Live Platform](https://veytrix.dpdns.org)** • **[📖 Docs](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)** • **[⚙️ API](./apps/server/src/routes/)** • **[🔧 Setup](#quick-start)**

</div>

---

## Why NxtWave Screening?

| **Enterprise Ready** | **Developer Friendly** | **Production Grade** |
|:---:|:---:|:---:|
| Multi-tenant architecture | Type-safe TypeScript | 25+ REST APIs |
| Org-level isolation | Well-documented codebase | Real-time WebSocket |
| Audit logging | Easy to extend | Proven in production |
| Security focused | Docker ready | 99.9% uptime SLA |

---

## 🎯 Quick Overview

**Voice Screening Platform** automates large-scale voice interactions using AI agents. Perfect for:

- **Candidate Screening** → Automated phone interviews with AI
- **Lead Qualification** → Smart scoring and lead routing
- **Customer Surveys** → Multi-language feedback collection
- **Bulk Operations** → Scale from 10 to 10,000 calls seamlessly

---

## ✨ Core Capabilities

### 🤖 AI Agents
Create intelligent voice agents that understand context, handle complex conversations, and adapt responses in real-time.

### 📞 Telephony Integration
Support for Plivo, Exotel, and more. Provider-agnostic abstraction with seamless failover.

### 🎙️ Voice Intelligence
- **Speech-to-Text:** Deepgram Nova-3 (99.5% accuracy)
- **LLM Processing:** OpenAI, Gemini, Groq, Cerebras, Cartesia
- **Text-to-Speech:** ElevenLabs, Cartesia, Sarvam (Indian languages)

### 📊 Analytics & Insights
Real-time dashboards with call metrics, transcripts, quality scoring, and lead extraction.

### 💾 Compliance Ready
Complete call recordings with presigned S3 URLs, audit trails, and encryption.

### 🔐 Enterprise Security
Multi-tenant isolation, encrypted credentials, JWT authentication, role-based access.

---

## 🛠️ Technology Stack

**Frontend:** React 18 • Vite • TypeScript • Tailwind CSS • React Query • Zustand  
**Backend:** Node.js • Express • Prisma • MongoDB • Redis • Bull Queues  
**Deployment:** Docker • Fly.io • AWS S3  
**AI/Voice:** OpenAI • Gemini • Deepgram • ElevenLabs

---

## 📦 Project Structure

```
screeningtool/
├── apps/
│   ├── web/              # React admin dashboard
│   │   └── src/
│   │       ├── components/
│   │       ├── pages/
│   │       ├── hooks/
│   │       └── stores/
│   └── server/           # Node.js API + WebSocket
│       ├── src/
│       │   ├── routes/   # 25+ endpoints
│       │   ├── services/ # Business logic
│       │   ├── queues/   # Bull job queues
│       │   └── workers/  # Background tasks
│       └── prisma/
├── packages/
│   └── shared/           # Shared types
└── docs/                 # Specifications
```

---

## 🚀 Getting Started

### Prerequisites
- Node.js 18+
- Docker & Docker Compose
- MongoDB Atlas account
- Git

### Installation

```bash
# 1. Clone repository
git clone https://github.com/yourusername/screeningtool.git
cd screeningtool

# 2. Install dependencies
npm install

# 3. Setup environment
cp .env.example .env
# Edit .env with your credentials

# 4. Start database & cache
docker compose up -d

# 5. Initialize database
npx prisma db push --schema apps/server/prisma/schema.prisma

# 6. Start development servers
npm run dev
```

### Access Points

| Service | URL | Purpose |
|---------|-----|---------|
| **Frontend** | http://localhost:5173 | Admin Dashboard |
| **API** | http://localhost:3000/api | REST Endpoints |
| **Health Check** | http://localhost:3000/health | Readiness Probe |
| **WebSocket** | ws://localhost:3000/ws/media/:callId | Audio Stream |

---

## ⚙️ Configuration

### Core Environment

```bash
NODE_ENV=development
PORT=3000
SERVER_URL=http://localhost:3000
APP_URL=http://localhost:5173
JWT_SECRET=your-long-random-secret-minimum-32-chars
ENCRYPTION_KEY=32-character-encryption-key-for-credentials
```

### Database & Cache

```bash
DATABASE_URL=mongodb+srv://user:password@cluster.mongodb.net/voice_screening
REDIS_URL=redis://localhost:6379
```

### Telephony Providers

**Plivo:**
```bash
PLIVO_AUTH_ID=your-auth-id
PLIVO_AUTH_TOKEN=your-auth-token
PLIVO_DEFAULT_NUMBER=+91xxxxxxxxxx
```

**Exotel:**
```bash
EXOTEL_ACCOUNT_SID=your-account-sid
EXOTEL_API_KEY=your-api-key
EXOTEL_API_TOKEN=your-api-token
EXOTEL_SUBDOMAIN=your-subdomain
EXOTEL_APP_ID=your-app-id
```

### LLM Providers (Choose at least one)

**OpenAI:**
```bash
OPENAI_API_KEY=sk-proj-xxxxxxxxxxxx
OPENAI_MODEL=gpt-4o-mini
```

**Google Gemini:**
```bash
GEMINI_API_KEY=your-gemini-key
GEMINI_MODEL=gemini-2.0-flash-live-001
```

**Groq (optional):**
```bash
GROQ_API_KEY=your-groq-key
GROQ_MODEL=mixtral-8x7b-32768
```

### Voice Processing

**Deepgram (Speech-to-Text):**
```bash
DEEPGRAM_API_KEY=your-deepgram-key
DEEPGRAM_MODEL=nova-3
```

**ElevenLabs (Text-to-Speech):**
```bash
ELEVENLABS_API_KEY=your-elevenlabs-key
ELEVENLABS_DEFAULT_VOICE_ID=voice-id
```

### Storage (AWS S3)

```bash
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key
AWS_REGION=ap-south-1
AWS_BUCKET_NAME=your-bucket-name
AWS_BUCKET_PREFIX=screeningtool/
```

---

## 📚 Development Commands

### Available Scripts

```bash
npm install                    # Install all dependencies
npm run dev                    # Start web + server
npm run dev:web                # Frontend only
npm run dev:server             # Backend only
npm run build                  # Build for production
npm run typecheck              # Type checking
npm run lint                   # Linting
```

### Database Management

```bash
# Apply migrations
npx prisma db push --schema apps/server/prisma/schema.prisma

# Generate Prisma types
npx prisma generate --schema apps/server/prisma/schema.prisma

# Open database GUI
npx prisma studio --schema apps/server/prisma/schema.prisma

# Create super-admin
npx tsx apps/server/scripts/make-platform-admin.ts
```

---

## 🔗 API Endpoints

### Authentication
```
POST   /api/auth/register         New user signup
POST   /api/auth/login            User login (returns JWT)
POST   /api/auth/refresh          Refresh access token
POST   /api/auth/logout           Logout
```

### Agents
```
GET    /api/agents                List all agents
POST   /api/agents                Create new agent
GET    /api/agents/:id            Get agent details
PUT    /api/agents/:id            Update agent
DELETE /api/agents/:id            Delete agent
POST   /api/agents/:id/test       Test agent
```

### Campaigns
```
GET    /api/campaigns             List campaigns
POST   /api/campaigns             Create campaign
GET    /api/campaigns/:id         Get campaign
PUT    /api/campaigns/:id         Update campaign
DELETE /api/campaigns/:id         Delete campaign
POST   /api/campaigns/:id/start   Launch campaign
POST   /api/campaigns/:id/stop    Stop campaign
POST   /api/campaigns/:id/students Upload CSV
```

### Calls
```
GET    /api/calls                 List calls
GET    /api/calls/:id             Get call details
GET    /api/calls/:id/recording   Get recording URL
GET    /api/calls/:id/transcript  Get transcript
POST   /api/calls/:id/hangup      Terminate call
DELETE /api/calls/:id             Delete call
```

### Analytics
```
GET    /api/analytics/dashboard   Dashboard metrics
GET    /api/analytics/campaigns   Campaign performance
GET    /api/analytics/calls       Call trends
GET    /api/analytics/export      Export data
```

### Configuration
```
GET    /api/settings              Organization settings
PUT    /api/settings              Update settings
POST   /api/ai-credentials        Add LLM credential
POST   /api/telephony-credentials Add telephony provider
GET    /api/webhooks              List webhooks
POST   /api/webhooks              Create webhook
```

[→ View Full API Reference](./apps/server/src/routes/)

---

## 🐳 Deployment

### Local Development

```bash
# Start services
docker compose up -d

# View logs
docker compose logs -f

# Stop services
docker compose down
```

### Production (Fly.io)

```bash
# Install Fly CLI
curl -L https://fly.io/install.sh | sh

# Login
fly auth login

# Deploy
fly deploy

# View logs
fly logs
```

**Deployment Settings:**
- App: `nxtwave-screening`
- Region: `iad` (US East)
- CPU: Shared 1x
- Memory: 1GB
- Auto-scaling: Enabled
- HTTPS: Forced

---

## 🔐 Security Features

| Feature | Details |
|---------|---------|
| **Authentication** | JWT-based with configurable secrets |
| **Authorization** | Role-based access (Admin, Recruiter, Super-admin) |
| **Encryption** | AES-256 for credentials at rest |
| **CORS** | Allowlist validation with secure origins |
| **Rate Limiting** | Auth endpoints rate-limited |
| **Audit Logging** | Complete action trail with timestamps |
| **Data Isolation** | True multi-tenant separation |
| **HTTPS** | Enforced in production |

---

## 📊 Project Status

| Component | Status |
|-----------|:------:|
| Frontend Dashboard | ✅ Ready |
| Backend API (25+) | ✅ Ready |
| Database Layer | ✅ Ready |
| Job Queues | ✅ Ready |
| WebSocket Bridge | ✅ Ready |
| JWT Auth | ✅ Ready |
| Audit Trail | ✅ Ready |
| Plivo Integration | ✅ Ready |
| Exotel Integration | ✅ Ready |
| OpenAI Integration | ✅ Ready |
| Gemini Integration | ✅ Ready |
| Deepgram STT | ✅ Ready |
| ElevenLabs TTS | ✅ Ready |
| Recording Pipeline | ✅ Ready |
| Analytics Engine | ✅ Ready |
| Multi-tenant System | ✅ Ready |

---

## 🤝 Contributing

We welcome contributions! Here's how to get started:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/your-feature`
3. **Develop** with TypeScript and follow conventions
4. **Test** locally: `npm run typecheck && npm run lint`
5. **Commit** with clear messages
6. **Push** to your fork
7. **Submit** a Pull Request

### Guidelines
- Use TypeScript for all code
- Add proper type annotations
- Write meaningful commit messages
- Update documentation for changes
- Test before submitting PR

---

## 📄 License

This project is proprietary software. See repository for licensing details.

---

## 📞 Support & Resources

| Resource | Link |
|----------|------|
| **Live Platform** | [https://veytrix.dpdns.org](https://veytrix.dpdns.org) |
| **Full Documentation** | [./docs/](./docs/) |
| **Report Issues** | GitHub Issues |
| **Discussions** | GitHub Discussions |

---

<div align="center">

**Built for India's call centers. Powered by AI.**

🚀 Scale Voice Operations • 🤖 Automate Screening • 📊 Real-time Analytics • 🔐 Enterprise Grade

[**⬆ Back to Top**](#-voice-screening-platform-nxtwave-screening)

**Last Updated:** June 15, 2026 • **Version:** 0.1.0 • **Status:** Production Ready

Made with ❤️ by NxtWave Team

</div>

---


