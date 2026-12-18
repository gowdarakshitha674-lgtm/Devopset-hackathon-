import {
  ArrowRight,
  BookmarkCheck,
  Briefcase,
  Code2,
  Compass,
  GraduationCap,
  Layers,
  Menu,
  MessageSquare,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { NovexaMark } from '../components/NovexaLogo';
import { SmartImage } from '../components/SmartImage';

interface LandingPageProps {
  isAuthenticated: boolean;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onOpenWorkspace: () => void;
}

const USE_CASES = [
  {
    audience: 'Software Developers',
    title: 'Debug Architecture & System Bottlenecks',
    description:
      'Break down distributed race conditions, compare caching strategies with pros and cons, and generate step-by-step migration plans.',
    icon: Code2,
  },
  {
    audience: 'Students & Researchers',
    title: 'Clarify Complex Concepts & Study Plans',
    description:
      'Turn overwhelming technical topics into plain-language explanations, worked examples, and structured weekly study roadmaps.',
    icon: GraduationCap,
  },
  {
    audience: 'Business & Product Teams',
    title: 'Evaluate Strategic Tradeoffs Faster',
    description:
      'Assess operational bottlenecks, weigh resource requirements against impact, and align teams around an actionable decision plan.',
    icon: Briefcase,
  },
  {
    audience: 'Everyday Productivity',
    title: 'Unblock Personal & Workflow Decisions',
    description:
      'Organize competing priorities, eliminate hidden friction in daily routines, and bookmark proven frameworks for later.',
    icon: Compass,
  },
];

export function LandingPage({
  isAuthenticated,
  onNavigateAuth,
  onOpenWorkspace,
}: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handlePrimaryAction = () => {
    if (isAuthenticated) {
      onOpenWorkspace();
    } else {
      onNavigateAuth('register');
    }
  };

  return (
    <div className="min-h-screen bg-[#060918] text-slate-100 flex flex-col">
      {/* Sticky Top Bar (3-zone contract) */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060918]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#home"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <NovexaMark className="h-7 w-7 shrink-0" />
            <span className="font-display">NOVEXA</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a
              href="#home"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Home
            </a>
            <a
              href="#features"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#about"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              About
            </a>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => onNavigateAuth('login')}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Login
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="hidden sm:inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Open Workspace' : 'Get Started'}
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden rounded-lg border border-slate-800 p-2 text-slate-300 hover:text-white"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-800 bg-[#080D22] px-6 py-4 space-y-3">
            <div className="flex flex-col gap-3 text-sm font-medium text-slate-300">
              <a href="#home" onClick={() => setMobileMenuOpen(false)}>
                Home
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)}>
                Features
              </a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>
                How It Works
              </a>
              <a href="#about" onClick={() => setMobileMenuOpen(false)}>
                About
              </a>
              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigateAuth('login');
                  }}
                  className="text-left text-slate-200"
                >
                  Login
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handlePrimaryAction();
              }}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {isAuthenticated ? 'Open Workspace' : 'Get Started'}
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section id="home" className="relative overflow-hidden border-b border-slate-800/70">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[780px] rounded-full bg-gradient-to-r from-indigo-600/20 via-violet-600/15 to-cyan-500/15 blur-3xl"
          />

          <div className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-sm font-medium text-cyan-400 mb-4">
                  AI-Powered Smart Problem Solver
                </p>

                <h1
                  className="font-display font-bold tracking-tight text-white leading-[1.08] mb-6"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.75rem)', textWrap: 'balance' }}
                >
                  Think Smarter. Solve Better. Move Forward.
                </h1>

                <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl mb-8">
                  Empowering smarter decisions through innovative technology and AI-driven
                  solutions. NOVEXA transforms ambiguous challenges into clear root-cause
                  analyses, weighted alternatives, and step-by-step execution plans.
                </p>

                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={handlePrimaryAction}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-6 py-3 text-sm font-semibold text-white hover:brightness-110 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Start Solving
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <a
                    href="#features"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-6 py-3 text-sm font-medium text-slate-200 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    Explore Features
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6 flex">
                <div className="relative w-full rounded-2xl border border-slate-800 bg-[#0B1126] overflow-hidden shadow-2xl">
                  <SmartImage
                    src="/src/assets/images/hero_novexa_decision_1797562818394.jpg"
                    alt="NOVEXA structured AI problem-solving decision matrix visualization"
                    className="w-full h-full min-h-[300px] lg:min-h-[420px] object-cover"
                    fallbackIcon={<Layers className="h-12 w-12 text-indigo-400" />}
                    fallbackTitle="NOVEXA Decision Architecture"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#060918] via-[#060918]/75 to-transparent p-6">
                    <div className="grid grid-cols-3 gap-4 border-t border-slate-700/60 pt-4 text-left">
                      <div>
                        <p className="text-xs text-slate-400">Analysis Depth</p>
                        <p className="text-sm font-semibold text-white mt-0.5">
                          Root Cause & Tradeoffs
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">Assistant Mode</p>
                        <p className="text-sm font-semibold text-white mt-0.5">
                          Real-Time Streaming
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-400">Workspace Sync</p>
                        <p className="text-sm font-semibold text-white mt-0.5">
                          Cloud History & Saves
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Overview */}
        <section id="features" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="max-w-2xl mb-12">
            <p className="text-sm font-medium text-indigo-400 mb-2">Core Capabilities</p>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Built for structured reasoning, not generic chat replies
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Marquee Feature 1 */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#0B1126]/90 backdrop-blur-md overflow-hidden flex flex-col">
              <div className="aspect-[16/9] w-full overflow-hidden border-b border-slate-800/80">
                <SmartImage
                  src="/src/assets/images/feature_assistant_visual_1797562818778.jpg"
                  alt="Interactive AI Assistant glass dialogue architecture"
                  className="w-full h-full object-cover"
                  fallbackIcon={<MessageSquare className="h-10 w-10 text-cyan-400" />}
                  fallbackTitle="AI Problem-Solving Assistant"
                />
              </div>
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-xl font-semibold text-white mb-2">
                    01. Interactive AI Problem-Solving Assistant
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Engage in multi-turn conversations powered by Google Gemini. NOVEXA asks
                    clarifying questions when details are missing, breaks down dense subjects into
                    plain language, and formats actionable step-by-step guidance.
                  </p>
                </div>
                <div className="mt-5 flex items-center gap-3 text-xs text-slate-400">
                  <span>Streaming responses</span>
                  <span aria-hidden="true">·</span>
                  <span>Persistent chat history</span>
                  <span aria-hidden="true">·</span>
                  <span>One-click bookmarking</span>
                </div>
              </div>
            </div>

            {/* Marquee Feature 2 */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#0B1126]/90 backdrop-blur-md overflow-hidden flex flex-col">
              <div className="aspect-[4/3] w-full overflow-hidden border-b border-slate-800/80">
                <SmartImage
                  src="/src/assets/images/feature_analyzer_visual_1797562817676.jpg"
                  alt="Multi-layered problem analyzer prism visualization"
                  className="w-full h-full object-cover"
                  fallbackIcon={<Layers className="h-10 w-10 text-violet-400" />}
                  fallbackTitle="7-Stage Problem Analyzer"
                />
              </div>
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-xl font-semibold text-white mb-2">
                    02. Seven-Stage Problem Analyzer
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Submit your challenge with category and priority level to generate a structured
                    breakdown: executive summary, root cause, key challenges, solution options,
                    recommendation, action plan, and expected outcome.
                  </p>
                </div>
                <div className="mt-5 flex items-center gap-3 text-xs text-slate-400">
                  <span>7 Categories</span>
                  <span aria-hidden="true">·</span>
                  <span>Saved to Firestore</span>
                </div>
              </div>
            </div>

            {/* Feature 3 */}
            <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0B1126]/90 p-7">
              <SlidersHorizontal className="h-6 w-6 text-cyan-400 mb-4" />
              <h3 className="font-display text-lg font-semibold text-white mb-2">
                03. Smart Decision Recommendations
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Compare recommended actions alongside alternative approaches—complete with
                advantages, disadvantages, required resources, difficulty rating, and estimated
                effort.
              </p>
            </div>

            {/* Feature 4 */}
            <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0B1126]/90 p-7">
              <BookmarkCheck className="h-6 w-6 text-indigo-400 mb-4" />
              <h3 className="font-display text-lg font-semibold text-white mb-2">
                04. Searchable History & Bookmarked Solutions
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Revisit past analyses and chat sessions anytime. Filter by category, sort by date,
                bookmark high-value answers, and copy solution playbooks in one click.
              </p>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="max-w-2xl mb-12">
            <p className="text-sm font-medium text-cyan-400 mb-2">Workflow</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
              From complex challenge to clear action in three steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl border border-slate-800 bg-[#0B1126]/70 p-7">
              <span className="font-mono text-sm font-semibold text-cyan-400 tabular-nums">01</span>
              <h3 className="font-display text-lg font-semibold text-white mt-3 mb-2">
                Frame the Challenge
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Describe what is blocked in the Problem Analyzer or open a dialogue with the AI
                Assistant. Tag your domain category and priority level.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1126]/70 p-7">
              <span className="font-mono text-sm font-semibold text-indigo-400 tabular-nums">02</span>
              <h3 className="font-display text-lg font-semibold text-white mt-3 mb-2">
                Inspect Root Causes & Options
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                NOVEXA isolates underlying causes, surfaces hidden constraints, and compares multiple
                solution paths by effort, difficulty, and tradeoffs.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0B1126]/70 p-7">
              <span className="font-mono text-sm font-semibold text-violet-400 tabular-nums">03</span>
              <h3 className="font-display text-lg font-semibold text-white mt-3 mb-2">
                Execute & Save Playbooks
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Follow the ordered action plan, bookmark proven solutions into your personal
                knowledge vault, and refine as conditions evolve.
              </p>
            </div>
          </div>
        </section>

        {/* Benefits & Example Use Cases */}
        <section id="about" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-5">
              <p className="text-sm font-medium text-indigo-400 mb-2">Why NOVEXA</p>
              <h2
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white mb-5"
                style={{ textWrap: 'balance' }}
              >
                Designed for people who solve hard problems every day
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed mb-6">
                Whether you are debugging production systems, organizing academic research, or
                planning business operations, unstructured advice slows decisions down. NOVEXA
                combines Gemini reasoning with private cloud persistence so every insight stays
                structured and reusable.
              </p>
              <div className="space-y-4 border-t border-slate-800 pt-6">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Clarity over vague generalities
                  </h3>
                  <p className="text-sm text-slate-400 mt-1">
                    Every analysis explicitly maps tradeoffs, required resources, and expected
                    outcomes.
                  </p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Private, user-scoped cloud workspace
                  </h3>
                  <p className="text-sm text-slate-400 mt-1">
                    Protected by Firebase Authentication and strict per-user Firestore security
                    rules.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
              {USE_CASES.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-800 bg-[#0B1126]/80 p-6 hover:border-indigo-500/50 transition-colors"
                  >
                    <Icon className="h-5 w-5 text-cyan-400 mb-3" />
                    <p className="text-xs font-medium text-slate-400 mb-1">{item.audience}</p>
                    <h3 className="font-display text-base font-semibold text-white mb-2">
                      {item.title}
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mx-auto max-w-7xl px-6 py-20">
          <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#0F1736] via-[#12163A] to-[#0B1126] p-8 sm:p-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mb-2">
                Ready to turn complex challenges into clear next steps?
              </h2>
              <p className="text-sm sm:text-base text-slate-300">
                Create your private NOVEXA workspace and run your first AI problem analysis.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-6 py-3 text-sm font-semibold text-white hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAuthenticated ? 'Go to Dashboard' : 'Start Solving Now'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#050814]">
        <div className="mx-auto max-w-7xl px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-center gap-2.5">
            <NovexaMark className="h-6 w-6" />
            <span className="font-display text-base font-bold text-white">NOVEXA</span>
            <span className="text-xs text-slate-500 ml-2">
              Empowering smarter decisions through AI-driven solutions.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-400">
            <a href="#home" className="hover:text-white transition-colors">
              Home
            </a>
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            <a href="#about" className="hover:text-white transition-colors">
              About
            </a>
            <a href="mailto:support@novexa.ai" className="hover:text-white transition-colors">
              support@novexa.ai
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
