# Voice Screening Platform (NxtWave Screening)

<div align="center">

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8+-blue)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Latest-green)](https://www.mongodb.com/)
[![React](https://img.shields.io/badge/React-18.3-blue)](https://react.dev/)

A multi-tenant, enterprise-grade AI voice screening platform built for automated candidate screening, lead qualification, and customer surveys. Designed for India outbound calling with support for multiple LLM and telephony providers.

[🌐 Live Platform](https://veytrix.dpdns.org) • [Documentation](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md) • [Project Structure](#-project-structure) • [API Reference](#-api-endpoints)

</div>

---

## 🎯 Overview

**Voice Screening Platform** is a self-hosted, production-ready solution that automates outbound voice interactions using AI agents. Built for teams managing large-scale screening and qualification workflows.

**Key Use Cases:**
- Automated candidate screening with AI agents
- Lead qualification through intelligent conversations
- Customer surveys and feedback collection
- Multi-language support for diverse call centers

**Designed for:** Teams, enterprises, and call centers managing bulk outbound calling campaigns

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

### Frontend (`@screening/web`)
- **React 18.3** - UI framework
- **Vite 5.4** - Build tool & dev server
- **TypeScript 5.8** - Type safety
- **Tailwind CSS 3.4** - Utility-first styling
- **TanStack React Query 5.80** - Data fetching & caching
- **Zustand 5.0** - State management
- **React Router 6.30** - Client-side routing
- **Axios 1.9** - HTTP client
- **Lucide React** - Icon library

### Backend (`@screening/server`)
- **Node.js 18+** with ES modules
- **Express.js 4.21** - Web framework
- **TypeScript 5.8** - Type-safe backend
- **Prisma 6.9** - Type-safe ORM
- **MongoDB** - Document database
- **Redis** - Cache, queues, session storage
- **Bull 4.16** - Job queue system
- **WebSocket (ws 8.18)** - Real-time media bridge
- **jsonwebtoken 9.0** - JWT authentication
- **bcryptjs 3.0** - Password hashing
- **Helmet 8.2** - HTTP security headers
- **CORS 2.8** - Cross-origin resource sharing
- **Morgan 1.10** - HTTP request logging
- **Multer 2.1** - File upload handling
- **Zod 3.25** - Schema validation

### Shared Package (`@screening/shared`)
- Shared types and constants across web and server
- Type-safe API contracts

### LLM & Voice Providers
- **OpenAI (gpt-4o-mini)** - Primary LLM
- **Google Gemini (2.0 flash live)** - Live voice model
- **Groq** - Alternative LLM provider
- **Cerebras** - Alternative LLM provider
- **Cartesia** - Voice synthesis and STT
- **Deepgram (Nova-3)** - Speech-to-text
- **ElevenLabs** - Text-to-speech synthesis
- **Sarvam** - Indian language support
- **Google Auth Library** - OAuth/credential management

### Infrastructure
- **Docker & Docker Compose** - Containerization
- **Fly.io** - Deployment platform (nxtwave-screening)
- **AWS S3** - Recording storage
- **MongoDB Atlas** - Cloud database
- **Redis** - Cache and job queues

## 📦 Project Structure

```
screeningtool/
├── apps/
│   ├── web/                          # React + Vite admin dashboard
│   │   ├── src/
│   │   │   ├── components/           # Reusable React components
│   │   │   ├── pages/                # Route-based page components
│   │   │   ├── hooks/                # Custom React hooks (queries, state)
│   │   │   ├── stores/               # Zustand state stores
│   │   │   ├── lib/                  # Utilities and helpers
│   │   │   ├── types/                # TypeScript types
│   │   │   ├── styles/               # Global CSS and Tailwind config
│   │   │   ├── router/               # React Router configuration
│   │   │   ├── App.tsx               # Root component
│   │   │   └── main.tsx              # Entry point
│   │   ├── vite.config.ts            # Vite configuration
│   │   ├── tsconfig.json             # TypeScript configuration
│   │   ├── tailwind.config.ts        # Tailwind CSS configuration
│   │   └── package.json
│   │
│   └── server/                       # Express + Node.js backend
│       ├── src/
│       │   ├── app.ts                # Express app setup with middleware
│       │   ├── index.ts              # Server startup and workers
│       │   ├── routes/               # API endpoint definitions
│       │   │   ├── agents.routes.ts              # Agent CRUD & management
│       │   │   ├── campaigns.routes.ts           # Campaign lifecycle
│       │   │   ├── batches.routes.ts             # Batch call management
│       │   │   ├── calls.routes.ts               # Call history & details
│       │   │   ├── analytics.routes.ts           # Metrics & reporting
│       │   │   ├── auth.routes.ts                # User authentication
│       │   │   ├── aiCredentials.routes.ts       # LLM provider setup
│       │   │   ├── telephonyCredentials.routes.ts # Telephony setup
│       │   │   ├── numbers.routes.ts             # Phone number management
│       │   │   ├── voices.routes.ts              # Voice/TTS configuration
│       │   │   ├── knowledgeBase.routes.ts       # AI context documents
│       │   │   ├── ratings.routes.ts             # Call ratings & scoring
│       │   │   ├── ratingTemplates.routes.ts     # Custom rating schemas
│       │   │   ├── webhooks.routes.ts            # Webhook integrations
│       │   │   ├── whatsapp.routes.ts            # WhatsApp campaigns
│       │   │   ├── recordings.routes.ts          # Recording access
│       │   │   ├── wallet.routes.ts              # Credit system
│       │   │   ├── balances.routes.ts            # Usage tracking
│       │   │   ├── invoices.routes.ts            # Billing
│       │   │   ├── platform.routes.ts            # Super-admin controls
│       │   │   └── dashboard.routes.ts           # Dashboard metrics
│       │   ├── middleware/
│       │   │   ├── auth.middleware.ts            # JWT verification & roles
│       │   │   ├── audit.middleware.ts           # Action logging
│       │   │   ├── errorHandler.ts               # Global error handling
│       │   │   ├── maintenance.middleware.ts     # Maintenance mode guard
│       │   │   └── requestLogger.ts              # HTTP request logging
│       │   ├── services/
│       │   │   ├── agents/                       # Agent business logic
│       │   │   ├── campaigns/                    # Campaign lifecycle management
│       │   │   ├── batches/                      # Batch processing
│       │   │   ├── calls/                        # Call orchestration
│       │   │   ├── analytics/                    # Metrics computation
│       │   │   ├── credentials/                  # Provider credential handling
│       │   │   ├── llm/                          # LLM abstraction layer
│       │   │   ├── gemini/                       # Gemini API integration
│       │   │   ├── google/                       # Google OAuth & auth
│       │   │   ├── stt/                          # Speech-to-text services
│       │   │   ├── tts/                          # Text-to-speech services
│       │   │   ├── recording/                    # Recording management
│       │   │   ├── telephony/                    # Telephony provider logic
│       │   │   ├── inbound/                      # Inbound call handling
│       │   │   ├── rating/                       # Call rating & scoring
│       │   │   ├── ratingTemplate/               # Rating schema management
│       │   │   ├── knowledgeBase/                # Document management
│       │   │   ├── storage/                      # S3 and file storage
│       │   │   ├── invoices/                     # Billing & invoicing
│       │   │   ├── settings/                     # Organization settings
│       │   │   ├── webhooks/                     # Webhook dispatcher
│       │   │   └── whatsapp/                     # WhatsApp integration
│       │   ├── queues/
│       │   │   ├── callQueue.ts                  # Call execution jobs
│       │   │   ├── ratingQueue.ts                # Rating/scoring jobs
│       │   │   ├── whatsappQueue.ts              # WhatsApp message jobs
│       │   │   └── retryLogic.ts                 # Retry strategies
│       │   ├── workers/
│       │   │   ├── callWorker.ts                 # Call execution processor
│       │   │   ├── ratingWorker.ts               # Automatic call rating
│       │   │   ├── campaignScheduler.ts          # Campaign schedule executor
│       │   │   ├── batchScheduler.ts             # Batch job scheduler
│       │   │   └── whatsappWorker.ts             # WhatsApp processor
│       │   ├── websocket/
│       │   │   ├── MediaBridgeServer.ts          # Audio frame handling
│       │   │   └── NotificationHub.ts            # Real-time notifications
│       │   ├── db/
│       │   │   └── prisma.ts                     # Prisma client instance
│       │   ├── config/
│       │   │   └── env.ts                        # Environment validation
│       │   ├── types/
│       │   │   └── *.ts                          # Shared TypeScript types
│       │   ├── utils/
│       │   │   ├── asyncHandler.ts               # Express async wrapper
│       │   │   ├── viewModels.ts                 # Response mappers
│       │   │   ├── quota.ts                      # Quota enforcement
│       │   │   ├── callControl.ts                # Call management utilities
│       │   │   ├── csv.ts                        # CSV parsing
│       │   │   ├── crypto.ts                     # Encryption utilities
│       │   │   ├── pool.ts                       # Connection pooling
│       │   │   └── callWindow.ts                 # Call scheduling logic
│       │   └── (other configuration files)
│       ├── prisma/
│       │   └── schema.prisma                     # Data model & migrations
│       ├── scripts/
│       │   └── make-platform-admin.ts            # Super-admin creation script
│       ├── package.json
│       ├── tsconfig.json
│       └── vite.config.ts
│
├── packages/
│   └── shared/
│       ├── src/
│       │   ├── index.ts
│       │   ├── constants/                        # Shared constants
│       │   └── types/                            # Shared type definitions
│       └── package.json
│
├── docs/
│   ├── VOICE_SCREENING_PLATFORM_MASTER_SPEC.md  # Complete product spec
│   └── (additional documentation)
│
├── docker-compose.yml                           # Local development services
├── Dockerfile                                   # Production image
├── fly.toml                                     # Fly.io deployment config
├── package.json                                 # Root monorepo config
└── README.md                                    # This file
```

## 🚀 Quick Start

### Prerequisites

- **Node.js** 18.0.0 or higher
- **npm** or **yarn** (npm v9+)
- **Docker** and **Docker Compose** (for Redis locally)
- **MongoDB Atlas** account (free tier available)
- **Git**

### Installation & Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/yourusername/screeningtool.git
   cd screeningtool
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   
   Update `.env` with your credentials (see [Environment Variables](#-environment-variables) below)

4. **Start Redis locally**
   ```bash
   docker compose up -d
   ```

5. **Initialize database**
   ```bash
   npx prisma db push --schema apps/server/prisma/schema.prisma
   ```

6. **Create platform admin (optional)**
   ```bash
   npx tsx apps/server/scripts/make-platform-admin.ts
   ```

7. **Start development servers**
   ```bash
   npm run dev
   ```

### Access URLs

| Service | URL | Purpose |
|---------|-----|---------|
| Frontend Dashboard | `http://localhost:5173` | Admin UI for agents, campaigns, calls |
| Backend API | `http://localhost:3000/api` | RESTful API endpoints |
| Health Check | `http://localhost:3000/health` | Readiness probe (MongoDB + Redis) |
| Media WebSocket | `ws://localhost:3000/ws/media/:callId` | Real-time audio streaming |

## ⚙️ Environment Variables

### Core Application Configuration

```env
# Runtime
NODE_ENV=development                    # development | production
PORT=3000                               # Backend port (Fly.io uses 8080)
SERVER_URL=http://localhost:3000        # Backend public URL
APP_URL=http://localhost:5173           # Frontend public URL
VITE_API_URL=http://localhost:3000/api  # API endpoint for frontend

# Security
JWT_SECRET=your-long-random-secret-32-chars-minimum   # JWT signing key
ENCRYPTION_KEY=32-character-encryption-key-must-be    # AES-256 credential encryption
```

### Database & Cache

```env
DATABASE_URL=mongodb+srv://user:password@cluster0.mongodb.net/voice_screening
REDIS_URL=redis://localhost:6379
```

### Telephony Providers

**Plivo** (optional)
```env
PLIVO_AUTH_ID=your-plivo-account-id
PLIVO_AUTH_TOKEN=your-plivo-auth-token
PLIVO_DEFAULT_NUMBER=+your-plivo-number
PLIVO_SIGNATURE_INSECURE=false          # Set true only for local dev with tunnels
```

**Exotel** (optional)
```env
EXOTEL_ACCOUNT_SID=your-account-sid
EXOTEL_API_KEY=your-exotel-api-key
EXOTEL_API_TOKEN=your-exotel-api-token
EXOTEL_SUBDOMAIN=your-subdomain
EXOTEL_APP_ID=your-app-id
EXOTEL_DEFAULT_NUMBER=your-exotel-number
```

### LLM Providers (at least one required for agent conversations)

**OpenAI**
```env
OPENAI_API_KEY=sk-proj-...your-openai-key
OPENAI_MODEL=gpt-4o-mini               # or gpt-4, gpt-3.5-turbo
```

**Google Gemini**
```env
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.0-flash-live-001
GEMINI_VOICE=Kore                      # Voice name for live responses
```

**Groq** (optional, fast inference)
```env
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=mixtral-8x7b-32768
```

**Cerebras** (optional)
```env
CEREBRAS_API_KEY=your-cerebras-key
CEREBRAS_MODEL=cerebras-7b
```

**Cartesia** (optional, integrated STT+TTS)
```env
CARTESIA_API_KEY=your-cartesia-api-key
CARTESIA_DEFAULT_VOICE_ID=voice-id-hash
CARTESIA_STT_MODEL=sonic-english       # Speech-to-text model
CARTESIA_TTS_MODEL=sonic-english       # Text-to-speech model
```

**Sarvam** (optional, Indian languages)
```env
SARVAM_API_KEY=your-sarvam-api-key
```

### Voice Processing

**Deepgram** (Speech-to-Text)
```env
DEEPGRAM_API_KEY=your-deepgram-key
DEEPGRAM_MODEL=nova-3                  # Latest STT model
```

**ElevenLabs** (Text-to-Speech)
```env
ELEVENLABS_API_KEY=your-elevenlabs-key
ELEVENLABS_DEFAULT_VOICE_ID=voice-id   # e.g., "21m00Tcm4TlvDq8ikWAM"
ELEVENLABS_DEFAULT_MODEL=eleven_monolingual_v1
```

### Cloud Storage (AWS S3 for recordings)

```env
AWS_ACCESS_KEY_ID=your-aws-access-key
AWS_SECRET_ACCESS_KEY=your-aws-secret-key
AWS_REGION=ap-south-1                  # Mumbai region for India
AWS_BUCKET_NAME=your-s3-bucket-name
AWS_BUCKET_PREFIX=screeningtool/       # Prefix for all uploaded files
```

## 💻 Development

### npm Workspace Scripts

```bash
# Install all dependencies across monorepo
npm install

# Start both web and server in parallel
npm run dev

# Start only frontend (Vite dev server on port 5173)
npm run dev:web

# Start only backend (with hot-reload via tsx)
npm run dev:server

# Build all packages for production
npm run build

# Type-check all packages
npm run typecheck

# Lint all packages
npm run lint
```

### Individual App Commands

```bash
# Frontend commands
npm run dev -w @screening/web
npm run build -w @screening/web
npm run lint -w @screening/web

# Backend commands
npm run dev -w @screening/server
npm run build -w @screening/server
npm run lint -w @screening/server

# Shared package
npm run build -w @screening/shared
```

### Database Operations

```bash
# Create/apply migrations
npx prisma db push --schema apps/server/prisma/schema.prisma

# Generate Prisma Client
npx prisma generate --schema apps/server/prisma/schema.prisma

# Open Prisma Studio (visual DB browser)
npx prisma studio --schema apps/server/prisma/schema.prisma

# Reset database (destructive)
npx prisma db push --schema apps/server/prisma/schema.prisma --force-reset
```

### Useful Scripts

```bash
# Create a platform super-admin account
npx tsx apps/server/scripts/make-platform-admin.ts

# Clear all data (use with caution)
npx prisma db execute --stdin --schema apps/server/prisma/schema.prisma < drop-all.sql
```

## 📚 Documentation

- **[Product Specification](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)** - Complete feature spec, architecture, and UX design
- **[Environment Variables](#-environment-variables)** - Detailed config reference
- **[API Endpoints](#-api-endpoints)** - Available REST endpoints

## 🔗 API Endpoints

All API endpoints are prefixed with `/api`. Authentication via Bearer token in `Authorization` header.

### Authentication (`/auth`)
- `POST /auth/register` - User registration
- `POST /auth/login` - User login (returns JWT)
- `POST /auth/refresh` - Refresh JWT token
- `POST /auth/logout` - Invalidate session

### Agents (`/agents`)
- `GET /agents` - List agents for organization
- `POST /agents` - Create new agent
- `GET /agents/:agentId` - Fetch agent details
- `PUT /agents/:agentId` - Update agent configuration
- `DELETE /agents/:agentId` - Delete agent
- `POST /agents/:agentId/test` - Test agent with sample input

### Campaigns (`/campaigns`)
- `GET /campaigns` - List campaigns with pagination
- `POST /campaigns` - Create campaign
- `GET /campaigns/:campaignId` - Fetch campaign details
- `PUT /campaigns/:campaignId` - Update campaign
- `DELETE /campaigns/:campaignId` - Delete campaign
- `POST /campaigns/:campaignId/start` - Launch campaign
- `POST /campaigns/:campaignId/stop` - Stop running campaign
- `POST /campaigns/:campaignId/students` - Upload CSV of students

### Batches (`/batches`)
- `GET /batches` - List batches
- `POST /batches` - Create batch from CSV
- `GET /batches/:batchId` - Fetch batch details
- `DELETE /batches/:batchId` - Delete batch
- `POST /batches/:batchId/call` - Trigger manual call

### Calls (`/calls`)
- `GET /calls` - List calls with filtering
- `GET /calls/:callId` - Fetch call details
- `GET /calls/:callId/recording-url` - Get presigned S3 URL
- `DELETE /calls/:callId` - Delete call record
- `POST /calls/:callId/hangup` - Terminate active call
- `GET /calls/:callId/transcript` - Get call transcript

### Analytics (`/analytics`)
- `GET /analytics/dashboard` - Dashboard metrics
- `GET /analytics/campaigns` - Campaign performance
- `GET /analytics/calls` - Call volume trends
- `GET /analytics/export` - Export raw data

### Credentials (`/ai-credentials`, `/telephony-credentials`)
- `GET /ai-credentials` - List LLM provider credentials
- `POST /ai-credentials` - Add new LLM credential
- `PUT /ai-credentials/:credentialId` - Update credential
- `DELETE /ai-credentials/:credentialId` - Remove credential
- `POST /telephony-credentials` - Add telephony provider
- `PUT /telephony-credentials/:credentialId` - Update telephony

### Settings (`/settings`)
- `GET /settings` - Fetch org settings
- `PUT /settings` - Update org settings
- `GET /settings/usage` - Current usage metrics
- `GET /settings/webhook-events` - List webhook event types

### Webhooks (`/webhooks`)
- `GET /webhooks` - List registered webhooks
- `POST /webhooks` - Register webhook
- `PUT /webhooks/:webhookId` - Update webhook
- `DELETE /webhooks/:webhookId` - Delete webhook
- `POST /webhooks/test/:webhookId` - Send test payload

For complete endpoint details, see `/apps/server/src/routes/`

## 🐳 Docker & Deployment

### Local Development with Docker

```bash
# Start Redis container
docker compose up -d

# View logs
docker compose logs -f redis

# Stop services
docker compose down

# Clean up (remove volumes)
docker compose down -v
```

### Production Deployment

The application is configured for **Fly.io** deployment (see `fly.toml`):

```toml
app = "nxtwave-screening"
primary_region = "iad"
kill_timeout = 60  # Graceful shutdown for active calls
```

**Deploy to Fly.io:**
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

**Environment on Fly.io:**
- Shared CPU VM (1x) with 1GB RAM
- 15-second health check interval
- Auto-scaling enabled
- HTTPS enforced

## 🔐 Security & Best Practices

### Authentication & Authorization
- JWT-based authentication with configurable secret
- Role-based access control (Admin, Recruiter, Super-admin)
- All routes require valid JWT token except public endpoints

### Credential Security
- All provider credentials encrypted with AES-256 before storage
- Encryption key never logged or exposed
- Credentials never returned in API responses
- Separate encrypted blob per credential per organization

### Data Protection
- CORS configured with allowlist validation
- Helmet.js for HTTP security headers
- Rate limiting on auth endpoints
- HTTPS enforced in production

### Audit & Compliance
- Audit middleware logs all state-changing operations
- User, timestamp, action, and resource tracked for every change
- Organization data completely isolated (multi-tenant)

### Operational Safety
- Call records tracked by UUID (never shared between calls)
- Graceful shutdown with 60-second drain for live calls
- Health check against MongoDB + Redis before accepting traffic
- Maintenance mode to pause all new calls during updates
- Process-level error handlers for unhandled rejections

## 📊 Project Status

| Component | Status | Notes |
|-----------|--------|-------|
| Frontend Dashboard | ✅ Production Ready | React + Vite, all UI pages implemented |
| Backend API | ✅ Production Ready | Express + Prisma, all CRUD endpoints |
| Database Layer | ✅ Production Ready | MongoDB with Prisma migrations |
| Job Queues | ✅ Production Ready | Bull queues with retry logic |
| WebSocket Media Bridge | ✅ Production Ready | Real-time audio streaming |
| Authentication | ✅ Production Ready | JWT with role-based access |
| Audit Logging | ✅ Production Ready | Complete action trail |
| Telephony Providers | ✅ Integrated | Plivo and Exotel implemented |
| LLM Integration | ✅ Integrated | OpenAI, Gemini, Groq, Cartesia, Cerebras |
| Voice Processing | ✅ Integrated | Deepgram STT, ElevenLabs + Cartesia TTS |
| Recording Pipeline | ✅ Production Ready | AWS S3 storage with presigned URLs |
| Analytics Engine | ✅ Production Ready | Real-time metrics and aggregation |
| Multi-Tenant System | ✅ Production Ready | Full org isolation with quotas |
| WhatsApp Integration | ✅ Beta | Campaign support with job queues |
| Knowledge Base | ✅ Production Ready | AI context document management |
| Rating System | ✅ Production Ready | Auto-rating with custom templates |

## 🤝 Contributing

We welcome contributions! To contribute:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/your-feature`
3. **Make** your changes with clear commit messages
4. **Test** locally: `npm run typecheck && npm run lint`
5. **Push** to your fork: `git push origin feature/your-feature`
6. **Submit** a Pull Request to `main` branch

### Development Guidelines
- Use TypeScript for all new code
- Follow existing code style and conventions
- Add types for all function parameters and returns
- Write meaningful commit messages
- Test changes locally before submitting PR
- Update documentation for new features

## 📄 License

This project is proprietary software. See the repository for licensing details.

## 📞 Support & Contact

For questions, issues, or feedback:
- **Live Platform:** [https://veytrix.dpdns.org](https://veytrix.dpdns.org)
- **Bug Reports:** Open an issue on GitHub
- **Documentation:** See `/docs/` folder
- **Feature Requests:** Discuss in GitHub Issues

---

<div align="center">

**Built for India's call centers. Powered by AI.** ☎️

**[⬆ back to top](#voice-screening-platform-nxtwave-screening)**

</div>
