import React, { useState, useEffect, useMemo } from "react";
import { io, Socket } from "socket.io-client";
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { 
  LayoutDashboard, 
  ClipboardList, 
  Send, 
  CheckCircle2, 
  AlertCircle,
  TrendingUp,
  MessageSquare,
  BarChart3,
  Users,
  Network
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { GoogleGenAI, Type } from "@google/genai";
import { SurveyResponse, CANDIDATES, QUESTIONS, QuestionResponse } from "./types";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { KnowledgeGraph } from "./components/KnowledgeGraph";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface GraphData {
  nodes: { id: string; group: number; label: string; val: number }[];
  links: { source: string; target: string; value: number }[];
}

export default function App() {
  const [view, setView] = useState<"survey" | "dashboard">("survey");
  const [surveys, setSurveys] = useState<SurveyResponse[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [analysis, setAnalysis] = useState<string>("");
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Survey Form State
  const [formData, setFormData] = useState<Record<string, QuestionResponse>>({
    q1: { best: "", bestReason: "", worst: "", worstReason: "" },
    q2: { best: "", bestReason: "", worst: "", worstReason: "" },
    q3: { best: "", bestReason: "", worst: "", worstReason: "" },
  });

  useEffect(() => {
    const socket = io();

    fetch("/api/surveys")
      .then((res) => res.json())
      .then((data) => setSurveys(data));

    socket.on("survey_updated", (data: SurveyResponse[]) => {
      setSurveys(data);
    });

    return () => {
      socket.close();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validation
    for (const q of QUESTIONS) {
      const resp = formData[q.id];
      if (!resp.best || !resp.worst || !resp.bestReason || !resp.worstReason) {
        alert("모든 질문에 대해 Best/Worst 선택 및 이유를 작성해주세요.");
        return;
      }
      if (resp.best === resp.worst) {
        alert(`${q.title}에서 Best와 Worst가 동일할 수 없습니다.`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/surveys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });
      if (response.ok) {
        setSubmitted(true);
      }
    } catch (error) {
      console.error("Error submitting survey:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const runAnalysis = async () => {
    if (surveys.length === 0) return;
    setIsAnalyzing(true);
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        setAnalysis("API 키가 설정되지 않았습니다. 서버 설정을 확인해주세요.");
        return;
      }
      const ai = new GoogleGenAI({ apiKey });
      const model = "gemini-3-flash-preview";
      
      const prompt = `
        다음은 설문 조사 결과입니다. 주관식 답변(이유)을 분석하여 다음 형식으로 요약하고, 
        주요 키워드와 그들 사이의 관계를 나타내는 지식 그래프(Knowledge Graph) 데이터를 생성해주세요.

        데이터:
        ${JSON.stringify(surveys.map(s => ({
          q1: { bestReason: s.q1.bestReason, worstReason: s.q1.worstReason },
          q2: { bestReason: s.q2.bestReason, worstReason: s.q2.worstReason },
          q3: { bestReason: s.q3.bestReason, worstReason: s.q3.worstReason },
        })))}
      `;

      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: "전체적인 분석 요약 (마크다운 형식)",
              },
              graph: {
                type: Type.OBJECT,
                properties: {
                  nodes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        group: { type: Type.INTEGER, description: "키워드 그룹 (0: 긍정, 1: 부정, 2: 중립/기타)" },
                        label: { type: Type.STRING },
                        val: { type: Type.INTEGER, description: "중요도/빈도 (1-10)" },
                      },
                      required: ["id", "group", "label", "val"],
                    },
                  },
                  links: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        source: { type: Type.STRING },
                        target: { type: Type.STRING },
                        value: { type: Type.INTEGER, description: "관계 강도 (1-10)" },
                      },
                      required: ["source", "target", "value"],
                    },
                  },
                },
                required: ["nodes", "links"],
              },
            },
            required: ["summary", "graph"],
          },
        },
      });

      const result = JSON.parse(response.text);
      setAnalysis(result.summary || "분석 결과를 가져오지 못했습니다.");
      setGraphData(result.graph);
    } catch (error) {
      console.error("Analysis error:", error);
      setAnalysis("AI 분석 중 오류가 발생했습니다.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const chartData = useMemo(() => {
    return QUESTIONS.map(q => {
      const counts: Record<string, { best: number; worst: number }> = {};
      CANDIDATES.forEach(c => counts[c] = { best: 0, worst: 0 });
      
      surveys.forEach(s => {
        const resp = (s as any)[q.id] as QuestionResponse;
        if (resp.best) counts[resp.best].best++;
        if (resp.worst) counts[resp.worst].worst++;
      });

      return {
        title: q.title,
        data: CANDIDATES.map(c => ({
          name: c,
          Best: counts[c].best,
          Worst: counts[c].worst,
        }))
      };
    });
  }, [surveys]);

  if (submitted) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white p-8 rounded-3xl shadow-xl max-w-md w-full text-center border border-stone-200"
        >
          <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
          </div>
          <h1 className="text-2xl font-bold text-stone-900 mb-2">설문 제출 완료!</h1>
          <p className="text-stone-600 mb-8">소중한 의견을 주셔서 감사합니다. 귀하의 응답이 성공적으로 기록되었습니다.</p>
          <button 
            onClick={() => { setSubmitted(false); setFormData({
              q1: { best: "", bestReason: "", worst: "", worstReason: "" },
              q2: { best: "", bestReason: "", worst: "", worstReason: "" },
              q3: { best: "", bestReason: "", worst: "", worstReason: "" },
            }); }}
            className="w-full py-3 bg-stone-900 text-white rounded-xl font-medium hover:bg-stone-800 transition-colors"
          >
            새로운 설문 작성하기
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-stone-200 px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-stone-900 rounded-lg flex items-center justify-center">
            <BarChart3 className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-lg tracking-tight">INTRANET SURVEY</span>
        </div>
        <div className="flex gap-1 bg-stone-100 p-1 rounded-xl">
          <button 
            onClick={() => setView("survey")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
              view === "survey" ? "bg-white shadow-sm text-stone-900" : "text-stone-500 hover:text-stone-700"
            )}
          >
            <ClipboardList className="w-4 h-4" />
            설문 참여
          </button>
          <button 
            onClick={() => setView("dashboard")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
              view === "dashboard" ? "bg-white shadow-sm text-stone-900" : "text-stone-500 hover:text-stone-700"
            )}
          >
            <LayoutDashboard className="w-4 h-4" />
            대시보드
          </button>
        </div>
      </nav>

      <main className="max-w-5xl mx-auto p-6 md:p-10">
        <AnimatePresence mode="wait">
          {view === "survey" ? (
            <motion.div
              key="survey"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <header className="mb-10">
                <h1 className="text-4xl font-bold tracking-tight mb-3">설문조사</h1>
                <p className="text-stone-500 text-lg">각 항목에 대해 최고의 선택(Best)과 최악의 선택(Worst)을 하나씩 고르고 그 이유를 적어주세요.</p>
              </header>

              <form onSubmit={handleSubmit} className="space-y-12">
                {QUESTIONS.map((q, idx) => (
                  <div key={q.id} className="bg-white rounded-3xl p-8 shadow-sm border border-stone-100 space-y-8">
                    <div className="flex items-start gap-4">
                      <span className="flex-shrink-0 w-8 h-8 bg-stone-900 text-white rounded-full flex items-center justify-center font-bold text-sm">
                        {idx + 1}
                      </span>
                      <h2 className="text-xl font-bold pt-1">{q.title}</h2>
                    </div>

                    <div className="grid md:grid-cols-2 gap-10">
                      {/* Best Selection */}
                      <div className="space-y-4">
                        <label className="flex items-center gap-2 text-emerald-600 font-bold uppercase text-xs tracking-widest">
                          <TrendingUp className="w-4 h-4" />
                          Best Choice
                        </label>
                        <select 
                          value={formData[q.id].best}
                          onChange={(e) => setFormData({
                            ...formData,
                            [q.id]: { ...formData[q.id], best: e.target.value }
                          })}
                          className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
                        >
                          <option value="">후보 선택...</option>
                          {CANDIDATES.map(c => (
                            <option key={c} value={c} disabled={formData[q.id].worst === c}>{c}</option>
                          ))}
                        </select>
                        <textarea 
                          placeholder="Best로 선택한 이유를 작성해주세요..."
                          value={formData[q.id].bestReason}
                          onChange={(e) => setFormData({
                            ...formData,
                            [q.id]: { ...formData[q.id], bestReason: e.target.value }
                          })}
                          className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl h-32 focus:ring-2 focus:ring-emerald-500 outline-none transition-all resize-none"
                        />
                      </div>

                      {/* Worst Selection */}
                      <div className="space-y-4">
                        <label className="flex items-center gap-2 text-rose-600 font-bold uppercase text-xs tracking-widest">
                          <AlertCircle className="w-4 h-4" />
                          Worst Choice
                        </label>
                        <select 
                          value={formData[q.id].worst}
                          onChange={(e) => setFormData({
                            ...formData,
                            [q.id]: { ...formData[q.id], worst: e.target.value }
                          })}
                          className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl focus:ring-2 focus:ring-rose-500 outline-none transition-all"
                        >
                          <option value="">후보 선택...</option>
                          {CANDIDATES.map(c => (
                            <option key={c} value={c} disabled={formData[q.id].best === c}>{c}</option>
                          ))}
                        </select>
                        <textarea 
                          placeholder="Worst로 선택한 이유를 작성해주세요..."
                          value={formData[q.id].worstReason}
                          onChange={(e) => setFormData({
                            ...formData,
                            [q.id]: { ...formData[q.id], worstReason: e.target.value }
                          })}
                          className="w-full p-4 bg-stone-50 border border-stone-200 rounded-2xl h-32 focus:ring-2 focus:ring-rose-500 outline-none transition-all resize-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}

                <button 
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-5 bg-stone-900 text-white rounded-2xl font-bold text-lg hover:bg-stone-800 transition-all flex items-center justify-center gap-3 shadow-lg shadow-stone-200 disabled:opacity-50"
                >
                  {isSubmitting ? "제출 중..." : (
                    <>
                      <Send className="w-5 h-5" />
                      설문 제출하기
                    </>
                  )}
                </button>
              </form>
            </motion.div>
          ) : (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-10"
            >
              <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div>
                  <h1 className="text-4xl font-bold tracking-tight mb-3">실시간 대시보드</h1>
                  <p className="text-stone-500 text-lg">현재까지 수집된 {surveys.length}개의 응답을 분석합니다.</p>
                </div>
                <div className="flex items-center gap-4 bg-white p-4 rounded-2xl shadow-sm border border-stone-100">
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-stone-400 uppercase tracking-widest">Total Responses</span>
                    <span className="text-2xl font-black text-stone-900">{surveys.length}</span>
                  </div>
                  <div className="w-10 h-10 bg-stone-100 rounded-full flex items-center justify-center">
                    <Users className="w-5 h-5 text-stone-600" />
                  </div>
                </div>
              </header>

              {/* Charts Grid */}
              <div className="grid gap-8">
                {chartData.map((chart, idx) => (
                  <div key={idx} className="bg-white rounded-3xl p-8 shadow-sm border border-stone-100">
                    <h3 className="text-xl font-bold mb-8 flex items-center gap-3">
                      <BarChart3 className="w-5 h-5 text-stone-400" />
                      {chart.title}
                    </h3>
                    <div className="h-[400px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chart.data} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f1f1" />
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#666', fontSize: 12 }} />
                          <YAxis axisLine={false} tickLine={false} tick={{ fill: '#666', fontSize: 12 }} />
                          <Tooltip 
                            contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0,0,0,0.1)' }}
                            cursor={{ fill: '#f8f9fa' }}
                          />
                          <Legend iconType="circle" wrapperStyle={{ paddingTop: '20px' }} />
                          <Bar dataKey="Best" fill="#10b981" radius={[4, 4, 0, 0]} barSize={40} />
                          <Bar dataKey="Worst" fill="#ef4444" radius={[4, 4, 0, 0]} barSize={40} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ))}
              </div>

              {/* AI Analysis Section */}
              <div className="bg-stone-900 rounded-3xl p-8 text-white shadow-xl">
                <div className="flex items-center justify-between mb-8">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center">
                      <MessageSquare className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold">AI 주관식 분석</h3>
                      <p className="text-stone-400 text-sm">Gemini AI가 텍스트 답변을 분석하여 인사이트를 제공합니다.</p>
                    </div>
                  </div>
                  <button 
                    onClick={runAnalysis}
                    disabled={isAnalyzing || surveys.length === 0}
                    className="px-6 py-3 bg-emerald-500 text-white rounded-xl font-bold hover:bg-emerald-400 transition-all disabled:opacity-50 flex items-center gap-2"
                  >
                    {isAnalyzing ? "분석 중..." : "AI 분석 실행"}
                  </button>
                </div>

                <div className="space-y-8">
                  {graphData && (
                    <div className="bg-white/5 rounded-2xl p-6 border border-white/10">
                      <div className="flex items-center gap-2 mb-4 text-emerald-400 font-bold text-sm uppercase tracking-widest">
                        <Network className="w-4 h-4" />
                        Knowledge Graph
                      </div>
                      <KnowledgeGraph data={graphData} />
                      <div className="mt-4 flex gap-4 text-xs text-stone-400">
                        <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#10b981]"></span> 긍정 키워드</div>
                        <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#ef4444]"></span> 부정 키워드</div>
                        <div className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#3b82f6]"></span> 중립/기타</div>
                      </div>
                    </div>
                  )}

                  <div className="bg-white/5 rounded-2xl p-6 min-h-[200px] border border-white/10">
                    {analysis ? (
                      <div className="prose prose-invert max-w-none">
                        <div className="whitespace-pre-wrap text-stone-300 leading-relaxed">
                          {analysis}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-stone-500 space-y-4 py-10">
                        <TrendingUp className="w-12 h-12 opacity-20" />
                        <p>분석 실행 버튼을 눌러 주관식 답변에 대한 통찰을 확인하세요.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Raw Feedback List */}
              <div className="bg-white rounded-3xl p-8 shadow-sm border border-stone-100">
                <h3 className="text-xl font-bold mb-8">최근 주관식 의견</h3>
                <div className="space-y-4">
                  {surveys.slice().reverse().slice(0, 5).map((s) => (
                    <div key={s.id} className="p-4 bg-stone-50 rounded-2xl border border-stone-100">
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-xs font-bold text-stone-400">{new Date(s.timestamp).toLocaleString()}</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {QUESTIONS.map(q => {
                          const resp = (s as any)[q.id] as QuestionResponse;
                          return (
                            <div key={q.id} className="text-sm">
                              <p className="font-bold text-stone-500 mb-1">{q.title.split(":")[0]}</p>
                              <p className="text-emerald-600">Best: {resp.best} - {resp.bestReason}</p>
                              <p className="text-rose-600">Worst: {resp.worst} - {resp.worstReason}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
