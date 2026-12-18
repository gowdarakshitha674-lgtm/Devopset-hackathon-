export type ProblemCategory =
  | 'Education'
  | 'Technology'
  | 'Programming'
  | 'Productivity'
  | 'Business'
  | 'Personal Development'
  | 'General Problems';

export const PROBLEM_CATEGORIES: ProblemCategory[] = [
  'Education',
  'Technology',
  'Programming',
  'Productivity',
  'Business',
  'Personal Development',
  'General Problems',
];

export type PriorityLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export const PRIORITY_LEVELS: PriorityLevel[] = ['Low', 'Medium', 'High', 'Critical'];

export type ThemePreference = 'dark' | 'light';

export interface UserProfile {
  userId: string;
  name: string;
  email: string;
  themePreference: ThemePreference;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProblemRecord {
  problemId: string;
  userId: string;
  title: string;
  description: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  createdAt?: unknown;
}

export interface SolutionOption {
  title: string;
  approach: string;
  pros: string[];
  cons: string[];
  effort: string;
  difficulty: 'Low' | 'Medium' | 'High';
}

export interface AnalysisRecord {
  analysisId: string;
  userId: string;
  problemId: string;
  problemTitle: string;
  category: ProblemCategory;
  priority: PriorityLevel;
  summary: string;
  rootCause: string;
  challenges: string[];
  solutions: SolutionOption[];
  recommendedSolution: string;
  actionPlan: string[];
  expectedOutcome: string;
  createdAt?: unknown;
}

export interface RecommendationPayload {
  recommendedActions: Array<{
    action: string;
    rationale: string;
    impact: string;
  }>;
  alternativeSolutions: Array<{
    title: string;
    description: string;
    pros: string[];
    cons: string[];
    requiredResources: string[];
    difficultyLevel: 'Low' | 'Medium' | 'High';
    estimatedEffort: string;
  }>;
  disclaimer: string;
}

export interface ConversationRecord {
  conversationId: string;
  userId: string;
  title: string;
  lastMessagePreview: string;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: unknown;
}

export interface SavedSolutionRecord {
  solutionId: string;
  userId: string;
  title: string;
  content: string;
  category: ProblemCategory;
  sourceType: 'chat' | 'analysis' | 'recommendation';
  createdAt?: unknown;
}

export type AppRoute =
  | 'landing'
  | 'auth'
  | 'dashboard'
  | 'assistant'
  | 'analyzer'
  | 'recommendations'
  | 'history'
  | 'saved'
  | 'profile'
  | 'settings';
