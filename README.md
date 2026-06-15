# 🎙️ Voice Screening Platform (NxtWave Screening)

<div align="center">

```
    ╔════════════════════════════════════════════════════════════╗
    ║                                                            ║
    ║    🤖  AI-POWERED VOICE SCREENING PLATFORM  📞            ║
    ║                                                            ║
    ║           Enterprise-Grade • Multi-Tenant                 ║
    ║         Production-Ready • India Optimized                ║
    ║                                                            ║
    ╚════════════════════════════════════════════════════════════╝
```

[![Node.js Version](https://img.shields.io/badge/Node.js-%3E%3D18.0.0-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8+-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Latest-green?style=for-the-badge&logo=mongodb)](https://www.mongodb.com/)
[![React](https://img.shields.io/badge/React-18.3-61dafb?style=for-the-badge&logo=react)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?style=for-the-badge&logo=express)](https://expressjs.com/)
[![Redis](https://img.shields.io/badge/Redis-Latest-dc382d?style=for-the-badge&logo=redis)](https://redis.io/)

---

## 🚀 Next-Generation AI Voice Automation

A **multi-tenant, enterprise-grade AI voice screening platform** built for automated candidate screening, lead qualification, and customer surveys. Designed specifically for India outbound calling with support for 10+ LLM and telephony providers.

### 🎯 Quick Links
[🌐 **Live Platform**](https://veytrix.dpdns.org) • [📖 **Full Spec**](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md) • [🏗️ **Architecture**](#-project-structure) • [⚙️ **API Docs**](#-api-endpoints) • [🔧 **Setup Guide**](#-quick-start)

---

## ✨ Why Choose NxtWave Screening?

<table>
<tr>
<td width="50%">

### 🎯 **For Enterprises**
- ✅ Multi-tenant architecture with org isolation
- ✅ Quota management & prepaid wallet system
- ✅ Complete audit trail of all actions
- ✅ Role-based access control (Admin/Recruiter)
- ✅ HIPAA-ready security & encryption

</td>
<td width="50%">

### 💡 **For Developers**
- ✅ Type-safe TypeScript codebase
- ✅ RESTful + WebSocket APIs
- ✅ Comprehensive API documentation
- ✅ Easy to extend & customize
- ✅ Production-ready Docker setup

</td>
</tr>
</table>

---

## 🎯 Overview

**Voice Screening Platform** is a self-hosted, production-ready solution that automates outbound voice interactions using AI agents. Built for teams managing large-scale screening and qualification workflows.

### 💼 **Key Use Cases**

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  📋  Candidate Screening      → Automate initial interviews     │
│  🎯  Lead Qualification       → Smart lead scoring & filtering  │
│  📞  Customer Surveys         → Multi-language feedback loops   │
│  🔄  Bulk Processing          → Scale from 10 to 10,000 calls   │
│  📊  Real-time Analytics      → Live dashboards & insights      │
│  💾  Recording & Compliance   → Audit trails & legal protection │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Designed for:** Teams, enterprises, and call centers managing bulk outbound calling campaigns

---

## 🌟 Core Features

### 🤖 **AI Agent Management**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 🧠 Create and manage reusable AI voice agents with multi-turn conversations
- 💬 Context-aware conversations with memory management
- 🔌 Integration with 10+ LLM providers (OpenAI, Gemini, Groq, Cerebras, Cartesia)
- 📊 Real-time agent performance monitoring & analytics
- ⚙️ Per-agent customization: prompts, tone, language, response time

</div>

### 📞 **Telephony Abstraction**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 🌐 Provider-agnostic abstraction layer (Plivo, Exotel, more)
- 🔐 Encrypted credential storage with automatic rotation
- ♻️ Graceful call handling with intelligent retry logic
- 📈 Load balancing across multiple providers
- 🚨 Failover support for maximum reliability

</div>

### 🎙️ **Voice Processing Pipeline**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- **STT:** Deepgram Nova-3 (99.5% accuracy, multilingual)
- **LLM:** OpenAI, Google Gemini (live voice), Groq, and more
- **TTS:** ElevenLabs, Cartesia, Sarvam (Indian languages)
- 🎵 Real-time audio frame processing via WebSocket
- 🔊 Audio enhancement & noise filtering

</div>

### 📊 **Campaign & Batch Management**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 📁 Reusable campaign templates for recurring workflows
- 📤 Bulk CSV imports (up to 5MB) with validation
- ⏰ Scheduled execution with configurable call windows
- 📈 Real-time progress tracking & status monitoring
- 🎚️ Automatic queue management with Bull

</div>

### 📈 **Analytics & Reporting**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 📊 Real-time dashboards with live metrics
- 📝 Auto-generated transcripts with timestamps
- ⭐ Automatic call rating & quality scoring
- 🏆 Lead scoring & outcome extraction
- 📥 CSV exports for external analysis
- 🔍 Advanced filtering & search capabilities

</div>

### 💾 **Call Recording & Storage**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- ☁️ AWS S3 integration for secure, scalable storage
- 🔗 Presigned URLs for browser playback (no public access)
- 📦 Organized storage with configurable prefixes
- 🎚️ Master platform-wide recording control switch
- 🔐 Encryption at rest & in transit

</div>

### 🔐 **Multi-Tenant Architecture**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 🏢 Complete organization-based data isolation
- 👥 Role-based access control (Admin, Recruiter, Super-admin)
- 📊 Quota management (agents, concurrent calls, monthly minutes)
- 💳 Prepaid wallet system with credit tracking
- 📝 Comprehensive audit logging of all actions

</div>

### 🌐 **Additional Features**
<div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

- 💬 WhatsApp campaign integration
- 📚 Knowledge base for contextual AI responses
- ⭐ Custom rating templates per organization
- 🪝 Webhook system for event integrations
- 🏥 Real-time health monitoring & readiness checks
- 🛠️ Platform-wide maintenance mode control

</div>

---

## 🛠 Technology Stack

<table>
<tr>
<td colspan="2" align="center"><b>🎨 Frontend Stack</b></td>
<td colspan="2" align="center"><b>⚙️ Backend Stack</b></td>
</tr>
<tr>
<td align="center">React 18.3</td>
<td align="center">Vite 5.4</td>
<td align="center">Node.js 18+</td>
<td align="center">Express.js 4.21</td>
</tr>
<tr>
<td align="center">TypeScript 5.8</td>
<td align="center">Tailwind CSS 3.4</td>
<td align="center">TypeScript 5.8</td>
<td align="center">Prisma 6.9</td>
</tr>
<tr>
<td align="center">React Query 5.80</td>
<td align="center">Zustand 5.0</td>
<td align="center">MongoDB</td>
<td align="center">Redis + Bull</td>
</tr>
<tr>
<td align="center">React Router 6.30</td>
<td align="center">Axios 1.9</td>
<td align="center">WebSocket (ws 8.18)</td>
<td align="center">Helmet 8.2</td>
</tr>
</table>

### 🧠 **AI & Voice Providers**

<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">

<div style="background: #fff3cd; padding: 10px; border-radius: 5px;">

**LLM Models** 🤖
- OpenAI (gpt-4o-mini, gpt-4)
- Google Gemini 2.0 (live voice)
- Groq (fast inference)
- Cerebras (efficient)
- Cartesia (integrated)

</div>

<div style="background: #d1ecf1; padding: 10px; border-radius: 5px;">

**Voice Services** 🎤
- Deepgram Nova-3 (STT)
- ElevenLabs (TTS)
- Cartesia (STT+TTS)
- Sarvam (Indian languages)
- Google Auth (OAuth)

</div>

</div>

### 🚀 **Infrastructure**

```
🐳 Docker & Docker Compose      →  Containerization
🪁 Fly.io (nxtwave-screening)   →  Production deployment
☁️  AWS S3                       →  Recording storage
📦 MongoDB Atlas                 →  Cloud database
⚡ Redis Cloud                   →  Cache & queues
```

---

## 📦 Project Structure

<details open>
<summary><b>📁 Click to expand directory tree</b></summary>

```
screeningtool/
├── 🎨 apps/
│   ├── web/                          # React + Vite admin dashboard
│   │   ├── src/
│   │   │   ├── 🧩 components/        # Reusable React components
│   │   │   ├── 📄 pages/             # Route-based page components
│   │   │   ├── 🪝 hooks/             # Custom React hooks
│   │   │   ├── 🗂️ stores/            # Zustand state stores
│   │   │   ├── 🛠️ lib/               # Utilities & helpers
│   │   │   ├── 📋 types/             # TypeScript types
│   │   │   ├── 🎨 styles/            # Global CSS
│   │   │   └── 🚀 main.tsx           # Entry point
│   │
│   └── ⚙️ server/                    # Express + Node.js backend
│       ├── src/
│       │   ├── 📡 routes/            # 25+ API endpoints
│       │   ├── 🔧 services/          # Business logic (22 services)
│       │   ├── 🔌 middleware/        # Auth, audit, logging
│       │   ├── 📋 queues/            # Bull job queues
│       │   ├── 👷 workers/           # Background processors
│       │   ├── 🔌 websocket/         # Real-time media bridge
│       │   ├── 🗂️ config/            # Environment config
│       │   └── 🛠️ utils/             # Helper utilities
│       ├── 🗄️ prisma/                # Database schema
│       └── 📜 scripts/               # Admin tools
│
├── 📦 packages/
│   └── shared/                       # Shared types & constants
│
├── 📚 docs/
│   └── VOICE_SCREENING_PLATFORM_MASTER_SPEC.md
│
└── 🐳 Docker & Config files
```

</details>

---

## 🚀 Quick Start

### 📋 Prerequisites

```bash
✅ Node.js 18.0.0 or higher
✅ npm v9+ or yarn
✅ Docker & Docker Compose
✅ MongoDB Atlas (free tier OK)
✅ Git
```

### 🎯 Installation & Setup

<table>
<tr>
<th>Step</th>
<th>Command</th>
<th>Description</th>
</tr>
<tr>
<td>1️⃣</td>
<td><code>git clone https://github.com/yourusername/screeningtool.git</code></td>
<td>Clone repository</td>
</tr>
<tr>
<td>2️⃣</td>
<td><code>npm install</code></td>
<td>Install all dependencies</td>
</tr>
<tr>
<td>3️⃣</td>
<td><code>cp .env.example .env</code></td>
<td>Create environment file</td>
</tr>
<tr>
<td>4️⃣</td>
<td><code>docker compose up -d</code></td>
<td>Start Redis locally</td>
</tr>
<tr>
<td>5️⃣</td>
<td><code>npx prisma db push --schema apps/server/prisma/schema.prisma</code></td>
<td>Initialize database</td>
</tr>
<tr>
<td>6️⃣</td>
<td><code>npm run dev</code></td>
<td>Start dev servers</td>
</tr>
</table>

### 🌐 Access URLs

<div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

| 🎯 Service | 📍 URL | 💡 Purpose |
|-----------|--------|-----------|
| **Frontend Dashboard** | `http://localhost:5173` | Admin UI for agents, campaigns, calls |
| **Backend API** | `http://localhost:3000/api` | RESTful API endpoints |
| **Health Check** | `http://localhost:3000/health` | Readiness probe (MongoDB + Redis) |
| **Media WebSocket** | `ws://localhost:3000/ws/media/:callId` | Real-time audio streaming |

</div>

---

## ⚙️ Environment Variables

### 🔑 Core Configuration

```bash
# 🚀 Runtime
NODE_ENV=development                              # development | production
PORT=3000                                         # Backend port
SERVER_URL=http://localhost:3000                  # Backend URL
APP_URL=http://localhost:5173                     # Frontend URL
VITE_API_URL=http://localhost:3000/api            # API endpoint

# 🔐 Security
JWT_SECRET=your-long-random-secret-32-chars-minimum
ENCRYPTION_KEY=32-character-encryption-key-must-be
```

### 🗄️ Database & Cache

```bash
DATABASE_URL=mongodb+srv://user:password@cluster0.mongodb.net/voice_screening
REDIS_URL=redis://localhost:6379
```

### 📞 Telephony Providers

**Plivo** 📱
```bash
PLIVO_AUTH_ID=your-plivo-account-id
PLIVO_AUTH_TOKEN=your-plivo-auth-token
PLIVO_DEFAULT_NUMBER=+your-plivo-number
```

**Exotel** 📱
```bash
EXOTEL_ACCOUNT_SID=your-account-sid
EXOTEL_API_KEY=your-exotel-api-key
EXOTEL_API_TOKEN=your-exotel-api-token
EXOTEL_SUBDOMAIN=your-subdomain
EXOTEL_APP_ID=your-app-id
EXOTEL_DEFAULT_NUMBER=your-exotel-number
```

### 🤖 LLM Providers

**OpenAI** 🟢
```bash
OPENAI_API_KEY=sk-proj-...your-openai-key
OPENAI_MODEL=gpt-4o-mini
```

**Google Gemini** 🔵
```bash
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.0-flash-live-001
GEMINI_VOICE=Kore
```

**Groq** ⚡
```bash
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=mixtral-8x7b-32768
```

**Cerebras, Cartesia, Sarvam** 🎨
```bash
CEREBRAS_API_KEY=your-cerebras-key
CARTESIA_API_KEY=your-cartesia-api-key
SARVAM_API_KEY=your-sarvam-api-key
```

### 🎤 Voice Processing

**Deepgram** (Speech-to-Text) 🎙️
```bash
DEEPGRAM_API_KEY=your-deepgram-key
DEEPGRAM_MODEL=nova-3
```

**ElevenLabs** (Text-to-Speech) 🔊
```bash
ELEVENLABS_API_KEY=your-elevenlabs-key
ELEVENLABS_DEFAULT_VOICE_ID=voice-id
ELEVENLABS_DEFAULT_MODEL=eleven_monolingual_v1
```

### ☁️ AWS S3 Storage

```bash
AWS_ACCESS_KEY_ID=your-aws-access-key
AWS_SECRET_ACCESS_KEY=your-aws-secret-key
AWS_REGION=ap-south-1          # Mumbai region for India
AWS_BUCKET_NAME=your-s3-bucket-name
AWS_BUCKET_PREFIX=screeningtool/
```

---

## 💻 Development Commands

### 🎯 Workspace Scripts

```bash
npm install                    # Install dependencies
npm run dev                    # Start both web + server
npm run dev:web                # Frontend only
npm run dev:server             # Backend only
npm run build                  # Build for production
npm run typecheck              # Type checking
npm run lint                   # Linting
```

### 🗄️ Database Operations

```bash
# Create/apply migrations
npx prisma db push --schema apps/server/prisma/schema.prisma

# Generate Prisma Client
npx prisma generate --schema apps/server/prisma/schema.prisma

# Open Prisma Studio (GUI)
npx prisma studio --schema apps/server/prisma/schema.prisma

# Create super-admin account
npx tsx apps/server/scripts/make-platform-admin.ts
```

---

## 📚 Documentation

<div style="background: #e8f5e9; padding: 15px; border-radius: 8px; margin: 10px 0;">

📖 **[Complete Product Specification](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)**
- Feature breakdown, architecture, UX design, and implementation guide

🔗 **[Environment Variables Guide](#-environment-variables)**
- Detailed configuration reference for all services

⚙️ **[API Endpoints Reference](#-api-endpoints)**
- Complete list of all available REST endpoints

</div>

---

## 🔗 API Endpoints (25+ Endpoints)

### 🔐 **Authentication** `/auth`
```
POST   /auth/register            🆕 User registration
POST   /auth/login               🔑 User login (returns JWT)
POST   /auth/refresh             🔄 Refresh token
POST   /auth/logout              🚪 Logout
```

### 🤖 **Agents** `/agents`
```
GET    /agents                   📋 List agents
POST   /agents                   ➕ Create agent
GET    /agents/:agentId          👀 Fetch details
PUT    /agents/:agentId          ✏️ Update
DELETE /agents/:agentId          🗑️ Delete
POST   /agents/:agentId/test     🧪 Test agent
```

### 📢 **Campaigns** `/campaigns`
```
GET    /campaigns                📋 List campaigns
POST   /campaigns                ➕ Create
GET    /campaigns/:campaignId    👀 Fetch details
PUT    /campaigns/:campaignId    ✏️ Update
DELETE /campaigns/:campaignId    🗑️ Delete
POST   /campaigns/:campaignId/start    ▶️ Launch
POST   /campaigns/:campaignId/stop     ⏹️ Stop
POST   /campaigns/:campaignId/students 📤 Upload CSV
```

### 📞 **Calls** `/calls`
```
GET    /calls                         📋 List calls
GET    /calls/:callId                 👀 Details
GET    /calls/:callId/recording-url   🎬 Download recording
GET    /calls/:callId/transcript      📝 Get transcript
DELETE /calls/:callId                 🗑️ Delete
POST   /calls/:callId/hangup          ☎️ Terminate call
```

### 📊 **Analytics** `/analytics`
```
GET    /analytics/dashboard      📊 Dashboard metrics
GET    /analytics/campaigns      📈 Campaign performance
GET    /analytics/calls          📞 Call trends
GET    /analytics/export         📥 Export data
```

### ⚙️ **Settings & Integration** `/settings`, `/webhooks`, `/credentials`
```
GET    /settings                      ⚙️ Org settings
PUT    /settings                      ✏️ Update settings
GET    /ai-credentials                🤖 LLM credentials
POST   /ai-credentials                ➕ Add LLM
POST   /telephony-credentials         📞 Add provider
GET    /webhooks                      🪝 List webhooks
POST   /webhooks                      ➕ Create webhook
```

📖 **[View Complete API Reference](./apps/server/src/routes/)**

---

## 🐳 Docker & Deployment

### 🚀 Local Development

```bash
# Start Redis container
docker compose up -d

# View logs
docker compose logs -f redis

# Stop all services
docker compose down

# Clean up (remove volumes)
docker compose down -v
```

### ☁️ Production on Fly.io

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

**Configuration:**
- 🏢 App: `nxtwave-screening`
- 🌍 Region: `iad` (US East)
- ⏱️ Graceful shutdown: 60 seconds (for active calls)
- 🚀 Auto-scaling: Enabled
- 🔒 HTTPS: Enforced

---

## 🔐 Security & Best Practices

<table>
<tr>
<td width="50%">

### 🔐 **Authentication & Authorization**
- JWT-based auth with configurable secret
- Role-based access control (Admin/Recruiter)
- All routes secured except public endpoints

### 🛡️ **Credential Security**
- AES-256 encryption at rest
- Never logged or exposed in responses
- Separate encrypted blob per credential

</td>
<td width="50%">

### 🔒 **Data Protection**
- CORS with allowlist validation
- Helmet.js security headers
- Rate limiting on auth endpoints
- HTTPS enforced in production

### 📝 **Audit & Compliance**
- Complete action audit trail
- User, timestamp, resource tracking
- Full data isolation (multi-tenant)

</td>
</tr>
</table>

---

## 📊 Project Status

<div style="background: #f3e5f5; padding: 15px; border-radius: 8px;">

| Component | Status | Details |
|-----------|:------:|---------|
| Frontend Dashboard | ✅ | React + Vite, fully implemented |
| Backend API | ✅ | Express + Prisma, 25+ endpoints |
| Database Layer | ✅ | MongoDB with migrations |
| Job Queues | ✅ | Bull with retry logic |
| WebSocket Bridge | ✅ | Real-time audio streaming |
| Authentication | ✅ | JWT + role-based access |
| Audit Logging | ✅ | Complete action trail |
| Telephony | ✅ | Plivo & Exotel integrated |
| LLM Integration | ✅ | 10+ providers supported |
| Voice Processing | ✅ | STT + TTS integrated |
| Recording Pipeline | ✅ | AWS S3 + presigned URLs |
| Analytics Engine | ✅ | Real-time metrics |
| Multi-Tenant | ✅ | Full org isolation |
| WhatsApp | ✅ | Beta ready |
| Knowledge Base | ✅ | Document management |
| Rating System | ✅ | Auto-rating + templates |

</div>

---

## 🤝 Contributing

<div style="background: #e3f2fd; padding: 15px; border-radius: 8px;">

We ❤️ contributions! Here's how:

1. 🍴 **Fork** the repository
2. 🌿 **Create** a feature branch: `git checkout -b feature/awesome-feature`
3. ✨ **Make** your changes
4. ✅ **Test** locally: `npm run typecheck && npm run lint`
5. 📤 **Push** to your fork: `git push origin feature/awesome-feature`
6. 🔄 **Submit** a Pull Request

### 📋 Guidelines
- Use TypeScript for all code
- Follow existing conventions
- Add proper types
- Write meaningful commit messages
- Update documentation

</div>

---

## 📄 License

This project is **proprietary software**. See repository for licensing details.

---

## 📞 Support & Contact

<div style="background: #fff3e0; padding: 20px; border-radius: 8px; text-align: center;">

### 🌟 **Get Started Today**

| Channel | Link |
|---------|------|
| 🌐 **Live Platform** | [https://veytrix.dpdns.org](https://veytrix.dpdns.org) |
| 🐛 **Bug Reports** | GitHub Issues |
| 📖 **Documentation** | `/docs/` folder |
| 💡 **Feature Ideas** | GitHub Discussions |

</div>

---

<div align="center">

```
╔════════════════════════════════════════════════════════╗
║                                                        ║
║     Built for India's call centers. Powered by AI.    ║
║                                                        ║
║   📞 Scale Your Operations • 🤖 Automate Screening    ║
║   📊 Real-time Analytics   • 🔐 Enterprise Security   ║
║                                                        ║
╚════════════════════════════════════════════════════════╝
```

### **[⬆ back to top](#-voice-screening-platform-nxtwave-screening)**

**Made with ❤️ by NxtWave Team**

`Last Updated: 2026-06-15` • `Version: 0.1.0` • `Status: Production Ready`

</div>

## ✨ Core Features

### 🤖 AI Agent Management
- Create and manage reusable AI voice agents
- Multi-turn conversation support with context awareness
- Integration with multiple LLM providers (OpenAI, Gemini, Groq, Cerebras, Cartesia)
- Real-time agent performance monitoring

### 📞 Telephony Abstraction
- Support for Plivo and Exotel providers
- Provider-agnostic business logic
- Encrypted credential storage
- Graceful call handling and retry logic

### 🎙️ Voice Processing Pipeline
- **STT:** Deepgram (Nova-3) for high-accuracy speech-to-text
- **LLM:** OpenAI (gpt-4o-mini), Google Gemini (2.0 flash live), Groq, and more
- **TTS:** ElevenLabs, Cartesia voice synthesis
- Real-time audio frame processing via WebSocket

### 📊 Campaign & Batch Management
- Reusable campaign templates for recurring workflows
- Bulk CSV-based batch imports (up to 5MB)
- Scheduled call execution with configurable call windows
- Campaign status tracking and progress monitoring

### 📈 Analytics & Reporting
- Real-time call metrics and dashboards
- Post-call transcript generation and storage
- Automatic call rating and quality scoring
- Extractable call outcomes and lead scoring
- CSV exports for external analysis

### 💾 Call Recording & Storage
- AWS S3 integration for secure recording storage
- Presigned URLs for browser playback
- Organized storage with configurable prefixes
- Master platform-wide recording control switch

### 🔐 Multi-Tenant Architecture
- Organization-based data isolation
- Role-based access control (Admin, Recruiter, System)
- Quota management per organization (agents, concurrent calls, monthly minutes)
- Prepaid wallet system with credit tracking
- Audit logging of all user actions

### 🌐 Additional Features
- WhatsApp campaign integration
- Knowledge base for contextual AI responses
- Custom rating templates per organization
- Webhook system for event integrations
- Real-time health monitoring
- Platform-wide maintenance mode control

## 🛠 Technology Stack

<table>
<tr>
<td colspan="2" align="center"><b>🎨 Frontend Stack</b></td>
<td colspan="2" align="center"><b>⚙️ Backend Stack</b></td>
</tr>
<tr>
<td align="center">React 18.3</td>
<td align="center">Vite 5.4</td>
<td align="center">Node.js 18+</td>
<td align="center">Express.js 4.21</td>
</tr>
<tr>
<td align="center">TypeScript 5.8</td>
<td align="center">Tailwind CSS 3.4</td>
<td align="center">TypeScript 5.8</td>
<td align="center">Prisma 6.9</td>
</tr>
<tr>
<td align="center">React Query 5.80</td>
<td align="center">Zustand 5.0</td>
<td align="center">MongoDB</td>
<td align="center">Redis + Bull</td>
</tr>
<tr>
<td align="center">React Router 6.30</td>
<td align="center">Axios 1.9</td>
<td align="center">WebSocket (ws 8.18)</td>
<td align="center">Helmet 8.2</td>
</tr>
</table>

### 🧠 **AI & Voice Providers**

<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">

<div style="background: #fff3cd; padding: 10px; border-radius: 5px;">

**LLM Models** 🤖
- OpenAI (gpt-4o-mini, gpt-4)
- Google Gemini 2.0 (live voice)
- Groq (fast inference)
- Cerebras (efficient)
- Cartesia (integrated)

</div>

<div style="background: #d1ecf1; padding: 10px; border-radius: 5px;">

**Voice Services** 🎤
- Deepgram Nova-3 (STT)
- ElevenLabs (TTS)
- Cartesia (STT+TTS)
- Sarvam (Indian languages)
- Google Auth (OAuth)

</div>

</div>

### 🚀 **Infrastructure**

```
🐳 Docker & Docker Compose      →  Containerization
🪁 Fly.io (nxtwave-screening)   →  Production deployment
☁️  AWS S3                       →  Recording storage
📦 MongoDB Atlas                 →  Cloud database
⚡ Redis Cloud                   →  Cache & queues
```

## 📦 Project Structure

<details open>
<summary><b>📁 Click to expand directory tree</b></summary>

```
screeningtool/
├── 🎨 apps/
│   ├── web/                          # React + Vite admin dashboard
│   │   ├── src/
│   │   │   ├── 🧩 components/        # Reusable React components
│   │   │   ├── 📄 pages/             # Route-based page components
│   │   │   ├── 🪝 hooks/             # Custom React hooks
│   │   │   ├── 🗂️ stores/            # Zustand state stores
│   │   │   ├── 🛠️ lib/               # Utilities & helpers
│   │   │   ├── 📋 types/             # TypeScript types
│   │   │   ├── 🎨 styles/            # Global CSS
│   │   │   └── 🚀 main.tsx           # Entry point
│   │
│   └── ⚙️ server/                    # Express + Node.js backend
│       ├── src/
│       │   ├── 📡 routes/            # 25+ API endpoints
│       │   ├── 🔧 services/          # Business logic (22 services)
│       │   ├── 🔌 middleware/        # Auth, audit, logging
│       │   ├── 📋 queues/            # Bull job queues
│       │   ├── 👷 workers/           # Background processors
│       │   ├── 🔌 websocket/         # Real-time media bridge
│       │   ├── 🗂️ config/            # Environment config
│       │   └── 🛠️ utils/             # Helper utilities
│       ├── 🗄️ prisma/                # Database schema
│       └── 📜 scripts/               # Admin tools
│
├── 📦 packages/
│   └── shared/                       # Shared types & constants
│
├── 📚 docs/
│   └── VOICE_SCREENING_PLATFORM_MASTER_SPEC.md
│
└── 🐳 Docker & Config files
```

</details>

## 🚀 Quick Start

### 📋 Prerequisites

```bash
✅ Node.js 18.0.0 or higher
✅ npm v9+ or yarn
✅ Docker & Docker Compose
✅ MongoDB Atlas (free tier OK)
✅ Git
```

### 🎯 Installation & Setup

<table>
<tr>
<th>Step</th>
<th>Command</th>
<th>Description</th>
</tr>
<tr>
<td>1️⃣</td>
<td><code>git clone https://github.com/yourusername/screeningtool.git</code></td>
<td>Clone repository</td>
</tr>
<tr>
<td>2️⃣</td>
<td><code>npm install</code></td>
<td>Install all dependencies</td>
</tr>
<tr>
<td>3️⃣</td>
<td><code>cp .env.example .env</code></td>
<td>Create environment file</td>
</tr>
<tr>
<td>4️⃣</td>
<td><code>docker compose up -d</code></td>
<td>Start Redis locally</td>
</tr>
<tr>
<td>5️⃣</td>
<td><code>npx prisma db push --schema apps/server/prisma/schema.prisma</code></td>
<td>Initialize database</td>
</tr>
<tr>
<td>6️⃣</td>
<td><code>npm run dev</code></td>
<td>Start dev servers</td>
</tr>
</table>

### 🌐 Access URLs

<div style="background: #e7f3ff; padding: 15px; border-radius: 8px; margin: 10px 0;">

| 🎯 Service | 📍 URL | 💡 Purpose |
|-----------|--------|-----------|
| **Frontend Dashboard** | `http://localhost:5173` | Admin UI for agents, campaigns, calls |
| **Backend API** | `http://localhost:3000/api` | RESTful API endpoints |
| **Health Check** | `http://localhost:3000/health` | Readiness probe (MongoDB + Redis) |
| **Media WebSocket** | `ws://localhost:3000/ws/media/:callId` | Real-time audio streaming |

</div>

## ⚙️ Environment Variables

### 🔑 Core Configuration

```bash
# 🚀 Runtime
NODE_ENV=development                              # development | production
PORT=3000                                         # Backend port
SERVER_URL=http://localhost:3000                  # Backend URL
APP_URL=http://localhost:5173                     # Frontend URL
VITE_API_URL=http://localhost:3000/api            # API endpoint

# 🔐 Security
JWT_SECRET=your-long-random-secret-32-chars-minimum
ENCRYPTION_KEY=32-character-encryption-key-must-be
```

### 🗄️ Database & Cache

```bash
DATABASE_URL=mongodb+srv://user:password@cluster0.mongodb.net/voice_screening
REDIS_URL=redis://localhost:6379
```

### 📞 Telephony Providers

**Plivo** 📱
```bash
PLIVO_AUTH_ID=your-plivo-account-id
PLIVO_AUTH_TOKEN=your-plivo-auth-token
PLIVO_DEFAULT_NUMBER=+your-plivo-number
```

**Exotel** 📱
```bash
EXOTEL_ACCOUNT_SID=your-account-sid
EXOTEL_API_KEY=your-exotel-api-key
EXOTEL_API_TOKEN=your-exotel-api-token
EXOTEL_SUBDOMAIN=your-subdomain
EXOTEL_APP_ID=your-app-id
EXOTEL_DEFAULT_NUMBER=your-exotel-number
```

### 🤖 LLM Providers

**OpenAI** 🟢
```bash
OPENAI_API_KEY=sk-proj-...your-openai-key
OPENAI_MODEL=gpt-4o-mini
```

**Google Gemini** 🔵
```bash
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.0-flash-live-001
GEMINI_VOICE=Kore
```

**Groq** ⚡
```bash
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=mixtral-8x7b-32768
```

**Cerebras, Cartesia, Sarvam** 🎨
```bash
CEREBRAS_API_KEY=your-cerebras-key
CARTESIA_API_KEY=your-cartesia-api-key
SARVAM_API_KEY=your-sarvam-api-key
```

### 🎤 Voice Processing

**Deepgram** (Speech-to-Text) 🎙️
```bash
DEEPGRAM_API_KEY=your-deepgram-key
DEEPGRAM_MODEL=nova-3
```

**ElevenLabs** (Text-to-Speech) 🔊
```bash
ELEVENLABS_API_KEY=your-elevenlabs-key
ELEVENLABS_DEFAULT_VOICE_ID=voice-id
ELEVENLABS_DEFAULT_MODEL=eleven_monolingual_v1
```

### ☁️ AWS S3 Storage

```bash
AWS_ACCESS_KEY_ID=your-aws-access-key
AWS_SECRET_ACCESS_KEY=your-aws-secret-key
AWS_REGION=ap-south-1          # Mumbai region for India
AWS_BUCKET_NAME=your-s3-bucket-name
AWS_BUCKET_PREFIX=screeningtool/
```

## 💻 Development Commands

### 🎯 Workspace Scripts

```bash
npm install                    # Install dependencies
npm run dev                    # Start both web + server
npm run dev:web                # Frontend only
npm run dev:server             # Backend only
npm run build                  # Build for production
npm run typecheck              # Type checking
npm run lint                   # Linting
```

### 🗄️ Database Operations

```bash
# Create/apply migrations
npx prisma db push --schema apps/server/prisma/schema.prisma

# Generate Prisma Client
npx prisma generate --schema apps/server/prisma/schema.prisma

# Open Prisma Studio (GUI)
npx prisma studio --schema apps/server/prisma/schema.prisma

# Create super-admin account
npx tsx apps/server/scripts/make-platform-admin.ts
```

## 📚 Documentation

- **[Product Specification](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)** - Complete feature spec, architecture, and UX design
- **[Environment Variables](#-environment-variables)** - Detailed config reference
- **[API Endpoints](#-api-endpoints)** - Available REST endpoints

## 🔗 API Endpoints (25+ Endpoints)

### 🔐 **Authentication** `/auth`
```
POST   /auth/register            🆕 User registration
POST   /auth/login               🔑 User login (returns JWT)
POST   /auth/refresh             🔄 Refresh token
POST   /auth/logout              🚪 Logout
```

### 🤖 **Agents** `/agents`
```
GET    /agents                   📋 List agents
POST   /agents                   ➕ Create agent
GET    /agents/:agentId          👀 Fetch details
PUT    /agents/:agentId          ✏️ Update
DELETE /agents/:agentId          🗑️ Delete
POST   /agents/:agentId/test     🧪 Test agent
```

### 📢 **Campaigns** `/campaigns`
```
GET    /campaigns                📋 List campaigns
POST   /campaigns                ➕ Create
GET    /campaigns/:campaignId    👀 Fetch details
PUT    /campaigns/:campaignId    ✏️ Update
DELETE /campaigns/:campaignId    🗑️ Delete
POST   /campaigns/:campaignId/start    ▶️ Launch
POST   /campaigns/:campaignId/stop     ⏹️ Stop
POST   /campaigns/:campaignId/students 📤 Upload CSV
```

### 📞 **Calls** `/calls`
```
GET    /calls                         📋 List calls
GET    /calls/:callId                 👀 Details
GET    /calls/:callId/recording-url   🎬 Download recording
GET    /calls/:callId/transcript      📝 Get transcript
DELETE /calls/:callId                 🗑️ Delete
POST   /calls/:callId/hangup          ☎️ Terminate call
```

### 📊 **Analytics** `/analytics`
```
GET    /analytics/dashboard      📊 Dashboard metrics
GET    /analytics/campaigns      📈 Campaign performance
GET    /analytics/calls          📞 Call trends
GET    /analytics/export         📥 Export data
```

### ⚙️ **Settings & Integration** `/settings`, `/webhooks`, `/credentials`
```
GET    /settings                      ⚙️ Org settings
PUT    /settings                      ✏️ Update settings
GET    /ai-credentials                🤖 LLM credentials
POST   /ai-credentials                ➕ Add LLM
POST   /telephony-credentials         📞 Add provider
GET    /webhooks                      🪝 List webhooks
POST   /webhooks                      ➕ Create webhook
```

📖 **[View Complete API Reference](./apps/server/src/routes/)**

## 🐳 Docker & Deployment

### 🚀 Local Development

```bash
# Start Redis container
docker compose up -d

# View logs
docker compose logs -f redis

# Stop all services
docker compose down

# Clean up (remove volumes)
docker compose down -v
```

### ☁️ Production on Fly.io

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

**Configuration:**
- 🏢 App: `nxtwave-screening`
- 🌍 Region: `iad` (US East)
- ⏱️ Graceful shutdown: 60 seconds (for active calls)
- 🚀 Auto-scaling: Enabled
- 🔒 HTTPS: Enforced

## 🔐 Security & Best Practices

<table>
<tr>
<td width="50%">

### 🔐 **Authentication & Authorization**
- JWT-based auth with configurable secret
- Role-based access control (Admin/Recruiter)
- All routes secured except public endpoints

### 🛡️ **Credential Security**
- AES-256 encryption at rest
- Never logged or exposed in responses
- Separate encrypted blob per credential

</td>
<td width="50%">

### 🔒 **Data Protection**
- CORS with allowlist validation
- Helmet.js security headers
- Rate limiting on auth endpoints
- HTTPS enforced in production

### 📝 **Audit & Compliance**
- Complete action audit trail
- User, timestamp, resource tracking
- Full data isolation (multi-tenant)

</td>
</tr>
</table>

## 📊 Project Status

<div style="background: #f3e5f5; padding: 15px; border-radius: 8px;">

| Component | Status | Details |
|-----------|:------:|---------|
| Frontend Dashboard | ✅ | React + Vite, fully implemented |
| Backend API | ✅ | Express + Prisma, 25+ endpoints |
| Database Layer | ✅ | MongoDB with migrations |
| Job Queues | ✅ | Bull with retry logic |
| WebSocket Bridge | ✅ | Real-time audio streaming |
| Authentication | ✅ | JWT + role-based access |
| Audit Logging | ✅ | Complete action trail |
| Telephony | ✅ | Plivo & Exotel integrated |
| LLM Integration | ✅ | 10+ providers supported |
| Voice Processing | ✅ | STT + TTS integrated |
| Recording Pipeline | ✅ | AWS S3 + presigned URLs |
| Analytics Engine | ✅ | Real-time metrics |
| Multi-Tenant | ✅ | Full org isolation |
| WhatsApp | ✅ | Beta ready |
| Knowledge Base | ✅ | Document management |
| Rating System | ✅ | Auto-rating + templates |

</div>

## 🤝 Contributing

<div style="background: #e3f2fd; padding: 15px; border-radius: 8px;">

We ❤️ contributions! Here's how:

1. 🍴 **Fork** the repository
2. 🌿 **Create** a feature branch: `git checkout -b feature/awesome-feature`
3. ✨ **Make** your changes
4. ✅ **Test** locally: `npm run typecheck && npm run lint`
5. 📤 **Push** to your fork: `git push origin feature/awesome-feature`
6. 🔄 **Submit** a Pull Request

### 📋 Guidelines
- Use TypeScript for all code
- Follow existing conventions
- Add proper types
- Write meaningful commit messages
- Update documentation

</div>

## 📄 License

This project is proprietary software. See the repository for licensing details.

## 📞 Support & Contact

<div style="background: #fff3e0; padding: 20px; border-radius: 8px; text-align: center;">

### 🌟 **Get Started Today**

| Channel | Link |
|---------|------|
| 🌐 **Live Platform** | [https://veytrix.dpdns.org](https://veytrix.dpdns.org) |
| 🐛 **Bug Reports** | GitHub Issues |
| 📖 **Documentation** | `/docs/` folder |
| 💡 **Feature Ideas** | GitHub Discussions |

</div>

---

<div align="center">

```
╔════════════════════════════════════════════════════════╗
║                                                        ║
║     Built for India's call centers. Powered by AI.    ║
║                                                        ║
║   📞 Scale Your Operations • 🤖 Automate Screening    ║
║   📊 Real-time Analytics   • 🔐 Enterprise Security   ║
║                                                        ║
╚════════════════════════════════════════════════════════╝
```

### **[⬆ back to top](#-voice-screening-platform-nxtwave-screening)**

**Made with ❤️ by NxtWave Team**

`Last Updated: 2026-06-15` • `Version: 0.1.0` • `Status: Production Ready`

</div>
