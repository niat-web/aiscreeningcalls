# 🎙️ Voice Screening Platform (NxtWave Screening)

**Enterprise-grade AI voice automation platform for candidate screening, lead qualification, and customer surveys. Part of the NxtDial ecosystem.**

<div align="center">

[![Node.js Version](https://img.shields.io/badge/Node.js-18+-brightgreen?style=flat-square&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Latest-green?style=flat-square&logo=mongodb)](https://www.mongodb.com/)
[![React](https://img.shields.io/badge/React-18.3-61dafb?style=flat-square&logo=react)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-black?style=flat-square&logo=express)](https://expressjs.com/)
[![Fly.io](https://img.shields.io/badge/Hosted%20on-Fly.io-7b3ff2?style=flat-square)](https://fly.io)

**[🌐 Live Platform](https://veytrix.dpdns.org)** | **[📖 Full Docs](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)** | **[🚀 Get Started](#quick-start)** | **[💬 Support](#support--contact)**

</div>

---

## Overview

**Voice Screening Platform** (VSP) is a production-ready, multi-tenant AI voice automation system designed for enterprises managing large-scale voice interactions. Built on the NxtDial ecosystem, it combines advanced speech processing, intelligent AI agents, and real-time analytics into a single, unified platform.

### What is NxtDial?

NxtDial is a comprehensive communication platform designed specifically for India's emerging tech ecosystem. Voice Screening Platform is a core component providing:

- **Scalable Voice Automation:** Handle 10 to 100,000 calls daily
- **Multi-Tenant Architecture:** Support multiple organizations with complete data isolation
- **Enterprise-Grade Security:** SOC 2 Type II compliance ready
- **Real-Time Intelligence:** AI-powered call analysis and lead scoring
- **Compliance Management:** Complete audit trails and recording compliance

---

## Key Features

### 🤖 Intelligent AI Agents

Create sophisticated voice agents that conduct natural conversations, understand context, and make real-time decisions.

**Capabilities:**
- Multi-turn conversations with memory
- Context-aware responses
- Dynamic agent routing
- Custom prompt engineering
- Real-time performance monitoring
- A/B testing for agent optimization

### 📞 Omnichannel Telephony

Support for multiple telephony providers with automatic failover and load balancing.

**Supported Providers:**
- Plivo (Primary)
- Exotel (Secondary)
- Extensible architecture for additional providers
- Geographic number support
- Caller ID management
- Call recording & compliance

### 🎙️ Advanced Voice Processing

Enterprise-grade speech recognition and synthesis with multilingual support.

**Speech-to-Text:**
- Deepgram Nova-3 (99.5% accuracy)
- Real-time transcription
- Multi-language support (40+ languages)
- Custom vocabulary support
- Accent optimization

**Language Models:**
- OpenAI GPT-4o-mini (Primary)
- Google Gemini 2.0 (Live voice)
- Groq (Fast inference)
- Cerebras (Efficient)
- Cartesia (Integrated STT+TTS)

**Text-to-Speech:**
- ElevenLabs (Natural voices, 30+ languages)
- Cartesia (Real-time synthesis)
- Sarvam (Indian language support)
- Voice cloning capability
- Custom voice training

### 📊 Real-Time Analytics

Comprehensive analytics dashboard with actionable insights.

**Metrics Tracked:**
- Call volume and duration
- Agent performance (response time, accuracy)
- Lead quality scoring
- Conversion rates
- Customer satisfaction (CSAT)
- Call outcome distribution
- Cost per call
- Custom KPI tracking

**Reporting:**
- Real-time dashboards
- Scheduled reports (daily/weekly/monthly)
- Custom report builder
- Data export (CSV, PDF, JSON)
- Integration with BI tools

### 💾 Secure Recording & Compliance

Enterprise-grade recording management with compliance controls.

**Features:**
- End-to-end encryption
- AWS S3 storage with versioning
- Automatic retention policies
- Presigned download URLs (no public access)
- Audit logging for all access
- GDPR/CCPA compliance ready
- Delete on schedule

### 🔐 Enterprise Security

Multi-tenant architecture with industry-leading security practices.

**Security Controls:**
- JWT-based authentication
- Role-based access control (RBAC)
- AES-256 credential encryption
- Encrypted at-rest & in-transit
- IP whitelisting
- API key rotation
- Two-factor authentication (2FA)
- Complete audit trail (all actions logged)
- SOC 2 Type II compliance path

### 📈 Campaign Management

Create, manage, and optimize voice campaigns at scale.

**Campaign Features:**
- Reusable templates
- CSV bulk import (up to 5MB)
- Scheduled execution
- Time zone optimization
- Automatic retry logic
- Progress tracking
- Campaign analytics
- A/B testing

### 💳 Usage & Billing

Prepaid wallet system with transparent pricing.

**Billing Features:**
- Pay-as-you-go model
- Per-minute pricing
- Prepaid credits
- Automatic top-up
- Detailed usage reports
- Invoice generation
- Volume discounts
- Cost per call analytics

---

## Use Cases

### 1. **Candidate Screening**
Automate initial phone interviews with pre-qualified candidates.

- **Benefit:** Reduce screening time by 80%
- **Example:** Contact 1,000 candidates in 2 days
- **Outcome:** Prioritized candidate list with scores

### 2. **Lead Qualification**
Score and qualify sales leads in real-time.

- **Benefit:** Improve sales team productivity
- **Example:** Qualify 500 leads daily automatically
- **Outcome:** Sales-ready lead list with conversion probability

### 3. **Customer Surveys**
Conduct multi-language surveys at scale.

- **Benefit:** Real-time customer feedback
- **Example:** Survey 2,000 customers weekly
- **Outcome:** Sentiment analysis and NPS scores

### 4. **Appointment Confirmation**
Confirm appointments and reduce no-shows.

- **Benefit:** Reduce no-show rate by 40%
- **Example:** Confirm 200 daily appointments
- **Outcome:** Optimized calendar and resource utilization

### 5. **Collections & Follow-ups**
Automated reminders and payment collection.

- **Benefit:** Reduce manual collection work
- **Example:** Contact 500 customers for follow-up
- **Outcome:** Improved payment recovery rate

### 6. **Market Research**
Conduct large-scale market research surveys.

- **Benefit:** Real-time data collection
- **Example:** Gather insights from 5,000 respondents
- **Outcome:** Actionable market intelligence

---

## Architecture

### High-Level Design

```
┌─────────────────────────────────────────────────────┐
│                   Frontend (React)                  │
│  • Admin Dashboard    • Agent Builder               │
│  • Campaign Manager   • Real-time Analytics         │
└────────────────┬────────────────────────────────────┘
                 │
┌────────────────▼────────────────────────────────────┐
│              REST API (Express.js)                  │
│  • 25+ Endpoints   • WebSocket Bridge               │
│  • JWT Auth        • Real-time Events               │
└────────────────┬────────────────────────────────────┘
                 │
    ┌────────────┼────────────┐
    │            │            │
    ▼            ▼            ▼
┌────────┐  ┌────────┐  ┌──────────┐
│MongoDB │  │Redis   │  │Bull      │
│Database│  │Cache   │  │Queues    │
└────────┘  └────────┘  └──────────┘
    │            │            │
    └────────────┼────────────┘
                 │
    ┌────────────▼────────────┐
    │  Background Workers     │
    │  • Call Executor        │
    │  • Rating Engine        │
    │  • Campaign Scheduler   │
    │  • Analytics Processor  │
    └─────────────────────────┘
             │
    ┌────────┼────────┬────────┐
    │        │        │        │
    ▼        ▼        ▼        ▼
┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐
│Plivo │ │Exotel│ │AWS S3│ │LLM   │
│Phone │ │Phone │ │Store │ │APIs  │
└──────┘ └──────┘ └──────┘ └──────┘
```

### Technology Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Frontend** | React 18 + Vite | Admin UI & Dashboard |
| **Backend** | Express.js + Node.js | REST API & WebSocket |
| **Database** | MongoDB | Primary data store |
| **Cache** | Redis | Session & cache layer |
| **Jobs** | Bull + Redis | Background job processing |
| **ORM** | Prisma | Type-safe database access |
| **Auth** | JWT + bcrypt | User authentication |
| **Deployment** | Docker + Fly.io | Container & hosting |
| **Storage** | AWS S3 | Call recordings |
| **Monitoring** | Fly.io Logs | Application logging |

---

## Quick Start

### Prerequisites

```bash
✓ Node.js 18.0.0 or higher
✓ npm 9.0.0 or yarn 4.0.0
✓ Docker & Docker Compose
✓ MongoDB Atlas account (free tier available)
✓ Git
```

### 5-Minute Setup

```bash
# 1. Clone and navigate
git clone https://github.com/yourusername/screeningtool.git
cd screeningtool

# 2. Install dependencies
npm install

# 3. Configure environment
cp .env.example .env
# Edit .env with your API keys and settings

# 4. Start local services
docker compose up -d

# 5. Initialize database
npx prisma db push --schema apps/server/prisma/schema.prisma

# 6. Launch development servers
npm run dev
```

**Access Points:**
- Frontend: `http://localhost:5173`
- API: `http://localhost:3000/api`
- Health: `http://localhost:3000/health`
- WebSocket: `ws://localhost:3000/ws/media/:callId`

---

## Configuration Guide

### Essential Environment Variables

```bash
# Application
NODE_ENV=development
PORT=3000
SERVER_URL=http://localhost:3000
APP_URL=http://localhost:5173

# Security
JWT_SECRET=your-long-random-secret-minimum-32-chars
ENCRYPTION_KEY=32-character-encryption-key-for-credentials

# Database
DATABASE_URL=mongodb+srv://user:password@cluster.mongodb.net/voice_screening
REDIS_URL=redis://localhost:6379
```

### Telephony Setup

**Plivo (Recommended for India):**
```bash
PLIVO_AUTH_ID=your-auth-id
PLIVO_AUTH_TOKEN=your-auth-token
PLIVO_DEFAULT_NUMBER=+91xxxxxxxxxx
```

**Exotel (Alternative for India):**
```bash
EXOTEL_ACCOUNT_SID=your-account-sid
EXOTEL_API_KEY=your-api-key
EXOTEL_API_TOKEN=your-api-token
EXOTEL_SUBDOMAIN=your-subdomain
EXOTEL_APP_ID=your-app-id
```

### LLM Configuration

**Primary (OpenAI):**
```bash
OPENAI_API_KEY=sk-proj-xxxxxxxxxxxx
OPENAI_MODEL=gpt-4o-mini
```

**Secondary (Gemini):**
```bash
GEMINI_API_KEY=your-gemini-key
GEMINI_MODEL=gemini-2.0-flash-live-001
```

### Voice Processing

**STT (Deepgram):**
```bash
DEEPGRAM_API_KEY=your-deepgram-key
DEEPGRAM_MODEL=nova-3
```

**TTS (ElevenLabs):**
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

## API Documentation

### REST Endpoints

**Authentication (`/api/auth`)**
```bash
POST   /auth/register           # New user signup
POST   /auth/login              # User login
POST   /auth/refresh            # Refresh JWT token
POST   /auth/logout             # Logout & invalidate
```

**Agents (`/api/agents`)**
```bash
GET    /agents                  # List all agents
POST   /agents                  # Create new agent
GET    /agents/:id              # Get agent details
PUT    /agents/:id              # Update agent
DELETE /agents/:id              # Delete agent
POST   /agents/:id/test         # Test agent with input
```

**Campaigns (`/api/campaigns`)**
```bash
GET    /campaigns               # List campaigns
POST   /campaigns               # Create campaign
GET    /campaigns/:id           # Get campaign
PUT    /campaigns/:id           # Update campaign
DELETE /campaigns/:id           # Delete campaign
POST   /campaigns/:id/start     # Launch campaign
POST   /campaigns/:id/stop      # Stop campaign
POST   /campaigns/:id/students  # Upload CSV contacts
```

**Calls (`/api/calls`)**
```bash
GET    /calls                   # List calls with filters
GET    /calls/:id               # Get call details
GET    /calls/:id/recording     # Get presigned recording URL
GET    /calls/:id/transcript    # Get call transcript
POST   /calls/:id/hangup        # Terminate active call
DELETE /calls/:id               # Delete call record
```

**Analytics (`/api/analytics`)**
```bash
GET    /analytics/dashboard     # Dashboard metrics
GET    /analytics/campaigns     # Campaign performance
GET    /analytics/calls         # Call volume trends
GET    /analytics/export        # Export data (CSV/JSON)
```

**Configuration (`/api/settings`)**
```bash
GET    /settings                # Get org settings
PUT    /settings                # Update org settings
POST   /ai-credentials          # Add LLM provider
POST   /telephony-credentials   # Add telephony provider
GET    /webhooks                # List webhooks
POST   /webhooks                # Create webhook
```

[→ Full API Reference](./apps/server/src/routes/)

---

## Development

### Project Structure

```
screeningtool/
├── apps/
│   ├── web/                    # React admin dashboard
│   │   ├── src/
│   │   │   ├── components/     # Reusable UI components
│   │   │   ├── pages/          # Page components
│   │   │   ├── hooks/          # Custom React hooks
│   │   │   ├── stores/         # Zustand stores
│   │   │   ├── lib/            # Utilities
│   │   │   └── types/          # TypeScript types
│   │   └── package.json
│   │
│   └── server/                 # Express backend
│       ├── src/
│       │   ├── routes/         # 25+ API endpoints
│       │   ├── services/       # Business logic
│       │   ├── middleware/     # Auth, logging, error handling
│       │   ├── queues/         # Bull job queues
│       │   ├── workers/        # Background processors
│       │   ├── websocket/      # Real-time media bridge
│       │   ├── config/         # Environment config
│       │   └── utils/          # Utilities
│       ├── prisma/             # Database schema
│       └── package.json
│
├── packages/
│   └── shared/                 # Shared types & constants
│
├── docs/                       # Comprehensive documentation
└── docker-compose.yml          # Local development setup
```

### Common Commands

```bash
# Development
npm run dev              # Start all in dev mode
npm run dev:web          # Frontend only
npm run dev:server       # Backend only

# Building
npm run build            # Build all packages
npm run build:web        # Build frontend
npm run build:server     # Build backend

# Quality
npm run typecheck        # TypeScript check
npm run lint             # ESLint
npm run test             # Run tests

# Database
npx prisma db push       # Apply migrations
npx prisma studio       # Open GUI
npx prisma generate     # Generate client
```

---

## Deployment

### Local Development with Docker

```bash
# Start services
docker compose up -d

# View logs
docker compose logs -f

# Stop services
docker compose down

# Reset (remove volumes)
docker compose down -v
```

### Production Deployment (Fly.io)

```bash
# Install Fly CLI
curl -L https://fly.io/install.sh | sh

# Authenticate
fly auth login

# Deploy from repository
fly deploy

# Monitor logs
fly logs -f

# View status
fly status
```

**Deployment Configuration:**
- App: `nxtwave-screening-bom`
- Region: `iad` (US East)
- Machine: Shared 1x CPU, 1GB RAM
- Auto-scaling: Enabled
- HTTPS: Enforced
- Health Check: Every 15 seconds

### Performance Metrics

**Expected Performance:**
- Latency: < 200ms for API calls
- Throughput: 100+ calls/minute
- Uptime: 99.9%+
- Database Queries: < 50ms average
- WebSocket Connections: 1000+ concurrent

---

## Security & Compliance

### Security Features

| Feature | Implementation |
|---------|-----------------|
| **Authentication** | JWT with HS256 algorithm |
| **Authorization** | Role-based access control (RBAC) |
| **Encryption** | AES-256 (credentials), TLS 1.3 (transit) |
| **Rate Limiting** | Token bucket on auth endpoints |
| **CORS** | Allowlist with configurable origins |
| **Logging** | Complete audit trail (immutable) |
| **Secrets** | Vault-ready design |
| **API Keys** | Rotating & versioned |

### Compliance Roadmap

- [x] GDPR Data handling (DPA ready)
- [x] CCPA Compliance ready
- [x] Audit logging (complete trails)
- [ ] SOC 2 Type II (Q3 2026)
- [ ] ISO 27001 (Q4 2026)
- [ ] HIPAA Compliance (Custom)

---

## Monitoring & Observability

### Health Checks

```bash
# Endpoint readiness
GET /health

# Database connectivity
GET /health/db

# Redis connectivity
GET /health/cache
```

### Logging

All operations logged with timestamps and user attribution:
- API requests/responses
- Authentication events
- Data mutations
- Error events
- System events

### Metrics to Track

- Call success rate
- Agent response time
- Database query performance
- API latency (p50, p95, p99)
- Error rates by endpoint
- Active concurrent calls
- Job queue depth
- Cache hit ratio

---

## Troubleshooting

### Common Issues

**Database connection failed**
```bash
# Check MongoDB URL format
# Verify IP whitelist on MongoDB Atlas
# Test connection: mongosh --connectionString=YOUR_URL
```

**Redis connection timeout**
```bash
# Verify Redis is running: redis-cli ping
# Check REDIS_URL format
# Ensure Redis port is accessible
```

**Agent not responding**
```bash
# Check LLM API key is valid
# Verify API key has correct permissions
# Check remaining API quota
# Review agent prompt for issues
```

**Calls not being made**
```bash
# Verify telephony credentials
# Check account balance/credits
# Confirm phone numbers are valid
# Review call logs for errors
```

---

## Production Checklist

Before going live, ensure:

- [ ] All environment variables configured
- [ ] Database backups enabled
- [ ] SSL certificates configured
- [ ] Rate limiting configured
- [ ] Error monitoring enabled (Sentry/similar)
- [ ] Logging to centralized store
- [ ] Database indexes created
- [ ] Redis persistence enabled
- [ ] Backup and disaster recovery plan
- [ ] Load testing completed
- [ ] Security audit completed
- [ ] Documentation updated
- [ ] Support plan established
- [ ] Monitoring dashboards setup

---

## Contributing

### Development Guidelines

1. **Fork** the repository
2. **Create** feature branch: `git checkout -b feature/your-feature`
3. **Follow** TypeScript conventions
4. **Add** tests for new features
5. **Test** locally: `npm run typecheck && npm run lint`
6. **Commit** with clear messages
7. **Push** to your fork
8. **Submit** Pull Request

### Code Standards

- Use TypeScript for all code
- Add proper type annotations
- Follow existing code style
- Write meaningful commit messages
- Update documentation
- Test before submitting PR

---

## Support & Contact

### Get Help

| Channel | Purpose |
|---------|---------|
| **[Live Platform](https://veytrix.dpdns.org)** | Access the application |
| **[Documentation](./docs/)** | Comprehensive guides |
| **GitHub Issues** | Bug reports & feature requests |
| **GitHub Discussions** | Questions & community support |
| **Email Support** | Enterprise support (custom plans) |

### Additional Resources

- **[Full Specification](./docs/VOICE_SCREENING_PLATFORM_MASTER_SPEC.md)** - Complete product documentation
- **[API Reference](./apps/server/src/routes/)** - Detailed endpoint documentation
- **[Environment Guide](#configuration-guide)** - Configuration reference

---

## License

This project is proprietary software. Unauthorized reproduction or distribution is prohibited.

For licensing inquiries: `legal@veytrix.io`

---

<div align="center">

**Powered by NxtDial • Built for India's Voice Economy**

🚀 Enterprise AI Voice Automation • 📞 Scale to Thousands of Calls • 🤖 AI-Powered Intelligence • 🔐 Enterprise-Grade Security

**Status:** Production Ready | **Version:** 1.0.0 | **Last Updated:** June 15, 2026

**[← Back to Top](#-voice-screening-platform-nxtwave-screening)**

Made with ❤️ by the NxtWave Team

</div>


