export interface SurveyResponse {
  id: number;
  timestamp: string;
  q1: QuestionResponse;
  q2: QuestionResponse;
  q3: QuestionResponse;
}

export interface QuestionResponse {
  best: string;
  bestReason: string;
  worst: string;
  worstReason: string;
}

export const CANDIDATES = [
  "MX 1",
  "MX 2",
  "VD 1",
  "VD 2",
  "DA 1",
  "DA 2",
];

export const QUESTIONS = [
  { id: "q1", title: "N+1" },
  { id: "q2", title: "N+2" },
  { id: "q3", title: "N+3" },
];
