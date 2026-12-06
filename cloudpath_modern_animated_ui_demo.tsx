import React, { useState, useEffect } from 'react';
import {
  Map,
  Zap,
  Trophy,
  Target,
  Flame,
  Gem,
  Heart,
  Check,
  Lock,
  Star,
  Crown,
  Sparkles,
  ArrowRight,
  RotateCcw,
  Shield,
  Server,
  DollarSign,
  Cloud,
  ChevronUp,
  ChevronDown,
  Award,
  CheckCircle2,
  XCircle,
  BookOpen,
  Gift
} from 'lucide-react';

// --- Gamified Path Nodes Data ---
const LEARNING_NODES = [
  {
    id: 1,
    title: 'Cloud Concepts',
    subtitle: 'IaaS, PaaS & SaaS Basics',
    xp: 20,
    status: 'completed',
    offset: 'translate-x-0',
    color: 'emerald',
    icon: Cloud,
    stars: 3
  },
  {
    id: 2,
    title: 'Global Infrastructure',
    subtitle: 'Regions & Availability Zones',
    xp: 25,
    status: 'completed',
    offset: '-translate-x-12 sm:-translate-x-16',
    color: 'emerald',
    icon: Sparkles,
    stars: 3
  },
  {
    id: 3,
    title: 'Core Azure Services',
    subtitle: 'Virtual Machines & Storage',
    xp: 30,
    status: 'active',
    offset: 'translate-x-10 sm:translate-x-16',
    color: 'sky',
    icon: Server,
    stars: 1
  },
  {
    id: 4,
    title: 'Security & Governance',
    subtitle: 'Zero Trust & Azure AD',
    xp: 35,
    status: 'locked',
    offset: '-translate-x-8 sm:-translate-x-12',
    color: 'indigo',
    icon: Shield,
    stars: 0
  },
  {
    id: 5,
    title: 'Pricing & SLA',
    subtitle: 'Cost Management & Calculators',
    xp: 40,
    status: 'locked',
    offset: 'translate-x-12 sm:translate-x-16',
    color: 'amber',
    icon: DollarSign,
    stars: 0
  },
  {
    id: 6,
    title: 'AZ-900 Boss Challenge',
    subtitle: 'Final Certification Gauntlet',
    xp: 100,
    status: 'locked',
    offset: 'translate-x-0',
    color: 'purple',
    icon: Crown,
    stars: 0,
    isBoss: true
  }
];

// --- Practice Quiz Questions ---
const QUIZ_QUESTIONS = [
  {
    id: 1,
    badge: 'CONCEPT CHECK',
    question: 'Which cloud capability lets an app automatically add more servers during a sudden traffic spike?',
    options: [
      { id: 'A', text: 'Elasticity & Auto-Scaling', emoji: '🚀' },
      { id: 'B', text: 'Manual Hardware Provisioning', emoji: '🔧' },
      { id: 'C', text: 'Cold Archive Storage', emoji: '🧊' },
      { id: 'D', text: 'On-Premises Backup', emoji: '🏢' }
    ],
    correct: 'A',
    fact: 'Elasticity automatically scales resources out during spikes and scales back in to save money!'
  },
  {
    id: 2,
    badge: 'SERVICE MODEL',
    question: 'You deploy your Python code directly to Azure App Service without managing any OS updates. What model is this?',
    options: [
      { id: 'A', text: 'Infrastructure as a Service (IaaS)', emoji: '🖥️' },
      { id: 'B', text: 'Platform as a Service (PaaS)', emoji: '⚡' },
      { id: 'C', text: 'Bare Metal Colocation', emoji: '🏗️' },
      { id: 'D', text: 'Local Desktop Hosting', emoji: '💻' }
    ],
    correct: 'B',
    fact: 'PaaS handles the OS, runtime, and servers so developers can focus 100% on their code.'
  },
  {
    id: 3,
    badge: 'HIGH AVAILABILITY',
    question: 'How do Azure Availability Zones protect your cloud applications from datacenter failures?',
    options: [
      { id: 'A', text: 'By storing passwords in plain text', emoji: '🔑' },
      { id: 'B', text: 'By isolating physically separate datacenters with independent power & cooling', emoji: '🛡️' },
      { id: 'C', text: 'By turning off servers every weekend', emoji: '😴' },
      { id: 'D', text: 'By limiting users to one region only', emoji: '🚧' }
    ],
    correct: 'B',
    fact: 'Each Availability Zone has independent power, cooling, and networking for 99.99% uptime!'
  },
  {
    id: 4,
    badge: 'CLOUD ECONOMICS',
    question: 'Moving from buying expensive upfront servers to paying monthly only for what you use shifts spending from:',
    options: [
      { id: 'A', text: 'OpEx to CapEx', emoji: '📉' },
      { id: 'B', text: 'CapEx to OpEx', emoji: '💳' },
      { id: 'C', text: 'Free Tier to Enterprise', emoji: '🏷️' },
      { id: 'D', text: 'Storage to Bandwidth', emoji: '📡' }
    ],
    correct: 'B',
    fact: 'Cloud computing replaces upfront Capital Expenditure (CapEx) with flexible Operational Expenditure (OpEx).'
  }
];

// --- Leaderboard Data ---
const LEADERBOARD_USERS = [
  { id: 1, name: 'Divya K.', xp: 1480, avatar: 'DK', color: 'bg-rose-500', trend: 'up', streak: 14 },
  { id: 2, name: 'Arjun Mehta', xp: 1350, avatar: 'AM', color: 'bg-amber-500', trend: 'up', streak: 9 },
  { id: 3, name: 'Siva Prasad (You)', xp: 1240, avatar: 'SP', color: 'bg-sky-500', trend: 'up', streak: 5, isYou: true },
  { id: 4, name: 'Varshini R.', xp: 1120, avatar: 'VR', color: 'bg-emerald-500', trend: 'same', streak: 7 },
  { id: 5, name: 'Neha Sharma', xp: 980, avatar: 'NS', color: 'bg-purple-500', trend: 'down', streak: 4 },
  { id: 6, name: 'Karthik V.', xp: 840, avatar: 'KV', color: 'bg-indigo-500', trend: 'down', streak: 2 },
  { id: 7, name: 'Rohan Das', xp: 610, avatar: 'RD', color: 'bg-teal-500', trend: 'down', streak: 1 }
];

// --- Custom Tactile & Bouncy Keyframes ---
const GamifiedStyles = () => (
  <style>{`
    @keyframes floatMascot {
      0%, 100% { transform: translateY(0px) rotate(-2deg); }
      50% { transform: translateY(-10px) rotate(3deg); }
    }
    @keyframes pulseRing {
      0% { transform: scale(0.95); opacity: 0.75; }
      70% { transform: scale(1.25); opacity: 0; }
      100% { transform: scale(1.25); opacity: 0; }
    }
    @keyframes popSpring {
      0% { transform: scale(0.85); }
      50% { transform: scale(1.12); }
      80% { transform: scale(0.97); }
      100% { transform: scale(1); }
    }
    @keyframes shakeWrong {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-8px); }
      40% { transform: translateX(8px); }
      60% { transform: translateX(-6px); }
      80% { transform: translateX(6px); }
    }
    @keyframes floatUpXp {
      0% { opacity: 1; transform: translateY(0) scale(0.8); }
      50% { opacity: 1; transform: translateY(-28px) scale(1.15); }
      100% { opacity: 0; transform: translateY(-54px) scale(1); }
    }
    @keyframes slideDrawerUp {
      from { transform: translateY(100%); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    @keyframes confettiFall {
      0% { transform: translateY(-20px) rotate(0deg); opacity: 1; }
      100% { transform: translateY(280px) rotate(540deg); opacity: 0; }
    }
    .animate-mascot {
      animation: floatMascot 3s ease-in-out infinite;
    }
    .animate-pulse-ring {
      animation: pulseRing 2s cubic-bezier(0.24, 0, 0.38, 1) infinite;
    }
    .animate-spring {
      animation: popSpring 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
    }
    .animate-shake {
      animation: shakeWrong 0.45s ease-in-out;
    }
    .animate-xp-float {
      animation: floatUpXp 1.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .animate-drawer {
      animation: slideDrawerUp 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
  `}</style>
);

// --- Friendly Animated Cloud Mascot Component ---
const CloudMascot = ({ mood = 'happy', message }) => {
  return (
    <div className="flex items-center gap-3 select-none">
      <div className="relative animate-mascot">
        <div className="w-16 h-14 bg-gradient-to-b from-sky-300 to-sky-500 rounded-3xl border-b-4 border-sky-600 shadow-lg flex flex-col items-center justify-center relative">
          {/* Cute Cloud Puffs */}
          <div className="w-7 h-7 bg-sky-300 rounded-full absolute -top-2.5 left-2" />
          <div className="w-8 h-8 bg-sky-300 rounded-full absolute -top-3.5 right-2.5" />
          {/* Expressive Eyes */}
          <div className="flex items-center gap-2.5 z-10 mt-1">
            {mood === 'celebrate' ? (
              <>
                <span className="text-white font-black text-xs">^</span>
                <span className="text-white font-black text-xs">^</span>
              </>
            ) : mood === 'oops' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-slate-900" />
                <span className="w-2.5 h-1 rounded-full bg-slate-900" />
              </>
            ) : (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-slate-900 relative">
                  <span className="w-1 h-1 rounded-full bg-white absolute top-0.5 left-0.5" />
                </span>
                <span className="w-2.5 h-2.5 rounded-full bg-slate-900 relative">
                  <span className="w-1 h-1 rounded-full bg-white absolute top-0.5 left-0.5" />
                </span>
              </>
            )}
          </div>
          {/* Rosy Cheeks & Smile */}
          <div className="flex items-center gap-3 z-10 mt-0.5">
            <span className="w-2 h-1 rounded-full bg-rose-300/90" />
            <span className="w-2.5 h-1.5 border-b-2 border-slate-900 rounded-full" />
            <span className="w-2 h-1 rounded-full bg-rose-300/90" />
          </div>
        </div>
      </div>

      {message && (
        <div className="relative bg-white border-2 border-slate-200 border-b-4 rounded-2xl px-4 py-2.5 shadow-xs max-w-xs animate-spring">
          <div className="w-3 h-3 bg-white border-l-2 border-b-2 border-slate-200 rotate-45 absolute -left-2 top-1/2 -translate-y-1/2" />
          <p className="text-xs sm:text-sm font-extrabold text-slate-700 leading-snug">{message}</p>
        </div>
      )}
    </div>
  );
};

// --- Celebratory Confetti Burst ---
const ConfettiBurst = () => {
  const pieces = [
    { left: '12%', color: 'bg-emerald-400', delay: '0s' },
    { left: '25%', color: 'bg-sky-400', delay: '0.08s' },
    { left: '38%', color: 'bg-amber-400', delay: '0.04s' },
    { left: '52%', color: 'bg-rose-400', delay: '0.12s' },
    { left: '66%', color: 'bg-purple-400', delay: '0.05s' },
    { left: '80%', color: 'bg-emerald-500', delay: '0.1s' },
    { left: '90%', color: 'bg-amber-300', delay: '0.02s' }
  ];
  return (
    <div className="fixed inset-x-0 top-16 pointer-events-none z-50 h-72 overflow-hidden">
      {pieces.map((p, idx) => (
        <span
          key={idx}
          style={{
            left: p.left,
            animation: `confettiFall 1.3s ease-out ${p.delay} forwards`
          }}
          className={`absolute top-0 w-3 h-3 rounded-sm ${p.color}`}
        />
      ))}
    </div>
  );
};

export default function App() {
  const [activeTab, setActiveTab] = useState('path');

  // Gamification Stats
  const [xp, setXp] = useState(1240);
  const [gems, setGems] = useState(320);
  const [streak, setStreak] = useState(5);
  const [hearts, setHearts] = useState(5);
  const [floatingXp, setFloatingXp] = useState(null);
  const [showConfetti, setShowConfetti] = useState(false);

  // Learning Path State
  const [nodes, setNodes] = useState(LEARNING_NODES);
  const [selectedNode, setSelectedNode] = useState(LEARNING_NODES[2]); // Active node

  // Practice Quiz State
  const [qIndex, setQIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState(null);
  const [answerState, setAnswerState] = useState('idle'); // 'idle' | 'correct' | 'wrong'
  const [comboCount, setComboCount] = useState(0);
  const [lessonComplete, setLessonComplete] = useState(false);

  // Daily Quests State
  const [quests, setQuests] = useState([
    { id: 1, title: 'Earn 50 XP today', progress: 50, target: 50, reward: 20, claimed: false, icon: Zap, color: 'amber' },
    { id: 2, title: 'Complete 1 Azure Lesson', progress: 1, target: 1, reward: 30, claimed: false, icon: BookOpen, color: 'sky' },
    { id: 3, title: 'Score 3 answers in a row', progress: 2, target: 3, reward: 40, claimed: false, icon: Flame, color: 'rose' }
  ]);

  const triggerXpGain = (amount) => {
    setXp((prev) => prev + amount);
    setFloatingXp(`+${amount} XP`);
    setTimeout(() => setFloatingXp(null), 1150);
  };

  const triggerCelebration = () => {
    setShowConfetti(true);
    setTimeout(() => setShowConfetti(false), 1400);
  };

  // Start a specific lesson from the winding path
  const handleStartLesson = (node) => {
    setQIndex(0);
    setSelectedOption(null);
    setAnswerState('idle');
    setComboCount(0);
    setLessonComplete(false);
    setActiveTab('quiz');
  };

  // Check Quiz Answer
  const handleCheckAnswer = () => {
    if (!selectedOption) return;
    const currentQ = QUIZ_QUESTIONS[qIndex];
    if (selectedOption === currentQ.correct) {
      setAnswerState('correct');
      const bonus = comboCount >= 2 ? 15 : 10;
      setComboCount((c) => c + 1);
      triggerXpGain(bonus);
      triggerCelebration();
      // Update combo quest progress
      setQuests((prev) =>
        prev.map((q) =>
          q.id === 3 ? { ...q, progress: Math.min(q.target, q.progress + 1) } : q
        )
      );
    } else {
      setAnswerState('wrong');
      setComboCount(0);
      setHearts((h) => Math.max(0, h - 1));
    }
  };

  // Next Quiz Question or Complete Lesson
  const handleContinueQuiz = () => {
    if (qIndex + 1 < QUIZ_QUESTIONS.length) {
      setQIndex((prev) => prev + 1);
      setSelectedOption(null);
      setAnswerState('idle');
    } else {
      setLessonComplete(true);
      setGems((g) => g + 25);
      triggerXpGain(30);
      triggerCelebration();

      // Unlock next node on the Learning Path!
      setNodes((prev) => {
        const activeIdx = prev.findIndex((n) => n.status === 'active');
        if (activeIdx === -1) return prev;
        return prev.map((node, idx) => {
          if (idx === activeIdx) return { ...node, status: 'completed', stars: 3 };
          if (idx === activeIdx + 1) return { ...node, status: 'active' };
          return node;
        });
      });
    }
  };

  const handleClaimQuest = (questId, rewardGems) => {
    setQuests((prev) =>
      prev.map((q) => (q.id === questId ? { ...q, claimed: true } : q))
    );
    setGems((g) => g + rewardGems);
    triggerCelebration();
  };

  const navTabs = [
    { id: 'path', label: 'Learn', icon: Map, activeColor: 'text-sky-600 bg-sky-50 border-sky-200' },
    { id: 'quiz', label: 'Practice', icon: Zap, activeColor: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
    { id: 'leaderboard', label: 'Leagues', icon: Trophy, activeColor: 'text-amber-600 bg-amber-50 border-amber-200' },
    { id: 'quests', label: 'Quests & Profile', icon: Target, activeColor: 'text-purple-600 bg-purple-50 border-purple-200' }
  ];

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-slate-800 font-sans selection:bg-sky-500/20 flex flex-col md:flex-row">
      <GamifiedStyles />
      {showConfetti && <ConfettiBurst />}

      {/* ===================================================================== */}
      {/* DESKTOP LEFT TACTILE NAVIGATION RAIL                                  */}
      {/* ===================================================================== */}
      <aside className="hidden md:flex flex-col justify-between w-64 bg-white border-r-2 border-slate-200 p-5 sticky top-0 h-screen shrink-0 z-30">
        <div>
          {/* Chunky Brand Logo */}
          <div
            onClick={() => setActiveTab('path')}
            className="flex items-center gap-3 px-2 mb-8 cursor-pointer group"
          >
            <div className="w-11 h-11 rounded-2xl bg-sky-500 border-b-4 border-sky-700 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <Cloud className="w-6 h-6 text-white fill-white" />
            </div>
            <div>
              <span className="text-2xl font-black tracking-tight text-sky-600">cloudpath</span>
              <span className="block text-[10px] font-black uppercase tracking-widest text-emerald-600">
                Play &amp; Certify
              </span>
            </div>
          </div>

          {/* Nav Buttons */}
          <nav className="space-y-2.5">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl font-extrabold text-sm uppercase tracking-wide border-2 transition-all ${
                    isActive
                      ? `${tab.activeColor} border-b-4 shadow-2xs`
                      : 'border-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-5 h-5 stroke-[2.5]" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Daily Goal Mini Card */}
        <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-200 border-b-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase text-amber-800">Daily XP Goal</span>
            <span className="text-xs font-black text-amber-600">50 / 50 XP</span>
          </div>
          <div className="w-full h-3 bg-amber-200/70 rounded-full overflow-hidden">
            <div className="h-full w-full bg-amber-500 rounded-full" />
          </div>
          <p className="text-[11px] font-bold text-amber-800 mt-2">
            🔥 Streak protected for today!
          </p>
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* MAIN CONTENT SHELL                                                    */}
      {/* ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0 pb-24 md:pb-10">
        {/* Sticky Top Gamified HUD Bar */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b-2 border-slate-200 px-4 sm:px-8 py-3">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
            {/* Active Course Badge */}
            <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-2xl bg-sky-50 border-2 border-sky-200 border-b-4">
              <span className="w-6 h-6 rounded-lg bg-sky-500 text-white font-black text-xs flex items-center justify-center">
                AZ
              </span>
              <span className="text-xs sm:text-sm font-black text-sky-900 hidden sm:inline">
                Azure Fundamentals
              </span>
            </div>

            {/* Live Animated Stats Pills */}
            <div className="flex items-center gap-2.5 sm:gap-4">
              {/* Streak */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-orange-50 border-2 border-orange-200 text-orange-600 font-black text-xs sm:text-sm hover:scale-105 transition-transform cursor-default">
                <Flame className="w-5 h-5 fill-orange-500 text-orange-500 animate-pulse" />
                <span>{streak}</span>
              </div>

              {/* XP with Floating +XP Pop */}
              <div className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-amber-50 border-2 border-amber-200 text-amber-600 font-black text-xs sm:text-sm hover:scale-105 transition-transform cursor-default">
                <Zap className="w-5 h-5 fill-amber-400 text-amber-500" />
                <span>{xp} XP</span>
                {floatingXp && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-amber-500 text-white text-xs font-black shadow-md animate-xp-float whitespace-nowrap">
                    {floatingXp}
                  </span>
                )}
              </div>

              {/* Gems */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-sky-50 border-2 border-sky-200 text-sky-600 font-black text-xs sm:text-sm hover:scale-105 transition-transform cursor-default">
                <Gem className="w-5 h-5 fill-sky-400 text-sky-500" />
                <span>{gems}</span>
              </div>

              {/* Hearts / Lives */}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-rose-50 border-2 border-rose-200 text-rose-600 font-black text-xs sm:text-sm">
                <Heart className="w-5 h-5 fill-rose-500 text-rose-500" />
                <span>{hearts}</span>
                {hearts < 5 && (
                  <button
                    onClick={() => setHearts(5)}
                    title="Refill Hearts"
                    className="ml-1 text-[10px] underline font-extrabold text-rose-700 hover:text-rose-900"
                  >
                    Refill
                  </button>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main View Container */}
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 pt-6">
          {/* ================================================================= */}
          {/* TAB 1: WINDING LEARNING PATH (DUOLINGO STYLE)                     */}
          {/* ================================================================= */}
          {activeTab === 'path' && (
            <div className="space-y-8 animate-spring">
              {/* Unit Header Banner */}
              <div className="rounded-3xl bg-gradient-to-r from-sky-500 to-indigo-600 border-b-8 border-indigo-800 p-6 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-black uppercase tracking-widest text-sky-100">
                    Unit 1 • Foundations
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-black mt-1">
                    Master Cloud Architecture
                  </h1>
                  <p className="text-sm text-sky-100 font-medium mt-1">
                    Complete each stepping stone to unlock your AZ-900 Boss Badge!
                  </p>
                </div>

                <button
                  onClick={() => handleStartLesson(selectedNode)}
                  className="self-start sm:self-center px-5 py-3 rounded-2xl bg-white text-indigo-700 font-black text-sm uppercase tracking-wide border-b-4 border-indigo-200 hover:bg-sky-50 active:translate-y-1 active:border-b-0 transition-all flex items-center gap-2 shrink-0"
                >
                  <Zap className="w-4 h-4 fill-amber-400 text-amber-500" />
                  <span>Jump In (+30 XP)</span>
                </button>
              </div>

              {/* Mascot Encouragement Bar */}
              <div className="flex justify-center">
                <CloudMascot
                  mood="happy"
                  message="Tap the bouncing Core Azure Services node below to keep your 5-day streak rolling!"
                />
              </div>

              {/* Winding Stepping-Stone Path */}
              <div className="relative py-6 flex flex-col items-center space-y-8">
                {nodes.map((node, idx) => {
                  const Icon = node.icon;
                  const isCompleted = node.status === 'completed';
                  const isActive = node.status === 'active';
                  const isLocked = node.status === 'locked';
                  const isSelected = selectedNode?.id === node.id;

                  let buttonClasses =
                    'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed';
                  if (isCompleted) {
                    buttonClasses =
                      'bg-emerald-500 border-emerald-700 text-white hover:bg-emerald-400 cursor-pointer';
                  } else if (isActive) {
                    buttonClasses =
                      'bg-sky-500 border-sky-700 text-white hover:bg-sky-400 cursor-pointer';
                  }

                  return (
                    <div
                      key={node.id}
                      className={`relative flex flex-col items-center transition-transform ${node.offset}`}
                    >
                      {/* Connector Line to Next Node */}
                      {idx < nodes.length - 1 && (
                        <div className="w-2 h-10 bg-slate-200 rounded-full -mb-2 mt-16 absolute top-5 -z-10" />
                      )}

                      {/* Floating "START" Callout Bubble above Active Node */}
                      {isActive && (
                        <div className="mb-2 px-3.5 py-1 rounded-xl bg-white border-2 border-sky-400 border-b-4 text-sky-600 font-black text-xs uppercase tracking-wider shadow-sm animate-bounce">
                          Start Here!
                        </div>
                      )}

                      {/* Circular Chunky 3D Node Button */}
                      <div className="relative">
                        {isActive && (
                          <span className="absolute inset-0 rounded-full bg-sky-400 animate-pulse-ring" />
                        )}
                        <button
                          onClick={() => !isLocked && setSelectedNode(node)}
                          className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-full border-b-8 flex flex-col items-center justify-center shadow-md active:translate-y-1.5 active:border-b-2 transition-all ${buttonClasses} ${
                            isSelected && !isLocked ? 'ring-4 ring-offset-4 ring-sky-400' : ''
                          }`}
                        >
                          {isLocked ? (
                            <Lock className="w-8 h-8" />
                          ) : isCompleted ? (
                            <Check className="w-9 h-9 stroke-[3.5]" />
                          ) : (
                            <Icon className="w-9 h-9 stroke-[2.5]" />
                          )}
                        </button>

                        {/* Crown / Stars Badge */}
                        {!isLocked && (
                          <div className="flex items-center justify-center gap-0.5 mt-2">
                            {[1, 2, 3].map((starNum) => (
                              <Star
                                key={starNum}
                                className={`w-4 h-4 ${
                                  starNum <= node.stars
                                    ? 'fill-amber-400 text-amber-500'
                                    : 'fill-slate-200 text-slate-300'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Node Label Pill */}
                      <span
                        className={`mt-1.5 px-3 py-1 rounded-xl text-xs font-extrabold ${
                          isLocked
                            ? 'text-slate-400'
                            : 'bg-white border border-slate-200 text-slate-800 shadow-2xs'
                        }`}
                      >
                        {node.title}
                      </span>

                      {/* Interactive Popover Action Card for Selected Node */}
                      {isSelected && !isLocked && (
                        <div className="mt-4 w-72 p-4 rounded-3xl bg-white border-2 border-sky-200 border-b-4 shadow-xl text-center animate-spring z-10">
                          <span className="text-[10px] font-black uppercase tracking-wider text-sky-600">
                            {isCompleted ? 'Completed • Practice Again' : 'Current Lesson'}
                          </span>
                          <h3 className="text-base font-black text-slate-900 mt-0.5">
                            {node.title}
                          </h3>
                          <p className="text-xs font-semibold text-slate-500 mt-1">
                            {node.subtitle}
                          </p>
                          <button
                            onClick={() => handleStartLesson(node)}
                            className="mt-4 w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-white font-black text-sm uppercase tracking-wider border-b-4 border-emerald-700 active:translate-y-1 active:border-b-0 transition-all"
                          >
                            {isCompleted ? `Practice (+${node.xp} XP)` : `Start Lesson (+${node.xp} XP)`}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 2: INTERACTIVE PRACTICE QUIZ (SOLOLEARN / DUOLINGO ENGINE)    */}
          {/* ================================================================= */}
          {activeTab === 'quiz' && (
            <div className="max-w-2xl mx-auto animate-spring">
              {!lessonComplete ? (
                <div className="space-y-6">
                  {/* Top Progress Bar + Combo Streak */}
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-4 bg-slate-200 rounded-full overflow-hidden p-0.5">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 rounded-full transition-all duration-500"
                        style={{
                          width: `${
                            ((qIndex + (answerState === 'correct' ? 1 : 0)) /
                              QUIZ_QUESTIONS.length) *
                            100
                          }%`
                        }}
                      />
                    </div>
                    {comboCount >= 2 && (
                      <span className="px-3 py-1 rounded-full bg-amber-100 border-2 border-amber-300 text-amber-800 font-black text-xs animate-spring">
                        🔥 {comboCount}x Combo!
                      </span>
                    )}
                  </div>

                  {/* Mascot + Question Header */}
                  <CloudMascot
                    mood={
                      answerState === 'correct'
                        ? 'celebrate'
                        : answerState === 'wrong'
                        ? 'oops'
                        : 'happy'
                    }
                    message={
                      answerState === 'correct'
                        ? 'Awesome! You nailed that cloud concept!'
                        : answerState === 'wrong'
                        ? 'No worries! Read the tip below and keep going!'
                        : QUIZ_QUESTIONS[qIndex].badge
                    }
                  />

                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-snug">
                    {QUIZ_QUESTIONS[qIndex].question}
                  </h2>

                  {/* Tactile 3D Option Cards */}
                  <div className="space-y-3">
                    {QUIZ_QUESTIONS[qIndex].options.map((opt) => {
                      const isSelected = selectedOption === opt.id;
                      const isCorrect = opt.id === QUIZ_QUESTIONS[qIndex].correct;

                      let cardStyle =
                        'bg-white border-slate-200 border-b-4 text-slate-800 hover:bg-slate-50';
                      if (answerState !== 'idle') {
                        if (isCorrect) {
                          cardStyle =
                            'bg-emerald-50 border-emerald-500 border-b-4 text-emerald-950';
                        } else if (isSelected && !isCorrect) {
                          cardStyle =
                            'bg-rose-50 border-rose-500 border-b-4 text-rose-950 animate-shake';
                        } else {
                          cardStyle = 'bg-slate-100 border-slate-200 text-slate-400 opacity-60';
                        }
                      } else if (isSelected) {
                        cardStyle =
                          'bg-sky-50 border-sky-500 border-b-4 text-sky-950 -translate-y-0.5';
                      }

                      return (
                        <button
                          key={opt.id}
                          disabled={answerState !== 'idle'}
                          onClick={() => setSelectedOption(opt.id)}
                          className={`w-full p-4 rounded-2xl border-2 text-left flex items-center justify-between gap-3 active:translate-y-1 active:border-b-2 transition-all ${cardStyle}`}
                        >
                          <div className="flex items-center gap-3.5">
                            <span
                              className={`w-9 h-9 rounded-xl border-2 font-black text-sm flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-sky-500 border-sky-600 text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-600'
                              }`}
                            >
                              {opt.id}
                            </span>
                            <span className="font-extrabold text-sm sm:text-base">{opt.text}</span>
                          </div>
                          <span className="text-xl shrink-0">{opt.emoji}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Check Button (when idle) */}
                  {answerState === 'idle' && (
                    <div className="pt-4">
                      <button
                        disabled={!selectedOption}
                        onClick={handleCheckAnswer}
                        className={`w-full py-4 rounded-2xl font-black text-base uppercase tracking-wider border-b-4 transition-all ${
                          selectedOption
                            ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-700 text-white active:translate-y-1 active:border-b-0 shadow-md'
                            : 'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        Check Answer
                      </button>
                    </div>
                  )}

                  {/* Bottom Celebratory / Feedback Drawer */}
                  {answerState !== 'idle' && (
                    <div
                      className={`p-5 rounded-3xl border-2 border-b-4 animate-drawer ${
                        answerState === 'correct'
                          ? 'bg-emerald-100 border-emerald-400 text-emerald-950'
                          : 'bg-rose-100 border-rose-400 text-rose-950'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {answerState === 'correct' ? (
                          <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-7 h-7 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1">
                          <h4 className="text-lg font-black">
                            {answerState === 'correct' ? 'Spot On! +10 XP' : 'Almost had it!'}
                          </h4>
                          <p className="text-xs sm:text-sm font-bold opacity-90 mt-1">
                            {QUIZ_QUESTIONS[qIndex].fact}
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={handleContinueQuiz}
                        className={`mt-4 w-full py-3.5 rounded-2xl font-black text-sm uppercase tracking-wider text-white border-b-4 active:translate-y-1 active:border-b-0 transition-all ${
                          answerState === 'correct'
                            ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-800'
                            : 'bg-rose-600 hover:bg-rose-500 border-rose-800'
                        }`}
                      >
                        Continue
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* Lesson Complete Celebration Screen */
                <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-8 p-8 text-center space-y-6 animate-spring">
                  <div className="w-24 h-24 rounded-3xl bg-amber-400 border-b-8 border-amber-600 mx-auto flex items-center justify-center shadow-lg animate-bounce">
                    <Trophy className="w-12 h-12 text-white" />
                  </div>

                  <div>
                    <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-xs uppercase">
                      Lesson Complete!
                    </span>
                    <h2 className="text-3xl font-black text-slate-900 mt-2">
                      Core Azure Services Unlocked!
                    </h2>
                    <p className="text-slate-500 font-bold text-sm mt-1">
                      You unlocked the next stepping stone on your Cloudpath!
                    </p>
                  </div>

                  {/* Reward Pill Boxes */}
                  <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto">
                    <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-200 border-b-4">
                      <span className="text-xs font-black uppercase text-amber-700">Total XP</span>
                      <p className="text-2xl font-black text-amber-600 mt-1">+30 XP</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-sky-50 border-2 border-sky-200 border-b-4">
                      <span className="text-xs font-black uppercase text-sky-700">Gems Won</span>
                      <p className="text-2xl font-black text-sky-600 mt-1">+25 💎</p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                    <button
                      onClick={() => handleStartLesson(selectedNode)}
                      className="px-6 py-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-sm uppercase border-b-4 border-slate-300 active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Practice Again</span>
                    </button>
                    <button
                      onClick={() => setActiveTab('path')}
                      className="px-8 py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-white font-black text-sm uppercase border-b-4 border-sky-700 active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center gap-2"
                    >
                      <span>Back to Learning Path</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 3: SAPPHIRE LEAGUE LEADERBOARD                                */}
          {/* ================================================================= */}
          {activeTab === 'leaderboard' && (
            <div className="max-w-2xl mx-auto space-y-6 animate-spring">
              {/* League Shield Header */}
              <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-4 p-6 text-center">
                <div className="flex justify-center items-center gap-3 mb-3">
                  <div className="w-12 h-14 rounded-2xl bg-slate-100 border-2 border-slate-200 flex items-center justify-center opacity-50">
                    <Shield className="w-6 h-6 text-slate-400" />
                  </div>
                  <div className="w-16 h-20 rounded-2xl bg-gradient-to-b from-sky-400 to-indigo-600 border-b-4 border-indigo-800 flex items-center justify-center shadow-lg">
                    <Trophy className="w-9 h-9 text-white" />
                  </div>
                  <div className="w-12 h-14 rounded-2xl bg-amber-50 border-2 border-amber-200 flex items-center justify-center opacity-60">
                    <Crown className="w-6 h-6 text-amber-500" />
                  </div>
                </div>
                <h1 className="text-2xl font-black text-slate-900">Sapphire League</h1>
                <p className="text-xs sm:text-sm font-bold text-slate-500 mt-1">
                  Top 3 learners advance to the Gold League • Ends in 2 days
                </p>
              </div>

              {/* Ranked List with Promotion Zone */}
              <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-4 overflow-hidden">
                {LEADERBOARD_USERS.map((user, idx) => {
                  const rank = idx + 1;
                  const isTopThree = rank <= 3;

                  return (
                    <React.Fragment key={user.id}>
                      <div
                        className={`px-5 py-4 flex items-center justify-between gap-4 border-b border-slate-100 transition-colors ${
                          user.isYou ? 'bg-sky-50/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          {/* Rank Medal */}
                          <span
                            className={`w-8 h-8 rounded-xl font-black text-sm flex items-center justify-center ${
                              rank === 1
                                ? 'bg-amber-400 text-white'
                                : rank === 2
                                ? 'bg-slate-300 text-slate-800'
                                : rank === 3
                                ? 'bg-orange-400 text-white'
                                : 'text-slate-500'
                            }`}
                          >
                            {rank}
                          </span>

                          {/* Avatar */}
                          <div
                            className={`w-11 h-11 rounded-2xl ${user.color} text-white font-black text-sm flex items-center justify-center shadow-xs`}
                          >
                            {user.avatar}
                          </div>

                          <div>
                            <p className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                              <span>{user.name}</span>
                              {user.isYou && (
                                <span className="px-2 py-0.5 rounded-full bg-sky-500 text-white text-[10px] font-black uppercase">
                                  You
                                </span>
                              )}
                            </p>
                            <p className="text-xs font-bold text-slate-400">
                              🔥 {user.streak} day streak
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-black text-sm sm:text-base text-slate-800">
                            {user.xp} XP
                          </span>
                          {user.trend === 'up' ? (
                            <ChevronUp className="w-5 h-5 text-emerald-500 stroke-[3]" />
                          ) : user.trend === 'down' ? (
                            <ChevronDown className="w-5 h-5 text-rose-500 stroke-[3]" />
                          ) : (
                            <span className="w-5 text-center text-slate-300 font-black">-</span>
                          )}
                        </div>
                      </div>

                      {/* Promotion Zone Divider after Rank 3 */}
                      {rank === 3 && (
                        <div className="bg-emerald-50 border-y-2 border-emerald-200 py-2 px-4 text-center">
                          <span className="text-xs font-black uppercase tracking-wider text-emerald-700 flex items-center justify-center gap-1.5">
                            <ChevronUp className="w-4 h-4 stroke-[3]" />
                            Promotion Zone to Gold League
                            <ChevronUp className="w-4 h-4 stroke-[3]" />
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* TAB 4: DAILY QUESTS & ACHIEVEMENTS PROFILE                        */}
          {/* ================================================================= */}
          {activeTab === 'quests' && (
            <div className="max-w-2xl mx-auto space-y-6 animate-spring">
              {/* Player Profile Card */}
              <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-4 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-sky-400 to-indigo-600 border-b-4 border-indigo-800 flex items-center justify-center text-2xl font-black text-white shadow-md">
                    SP
                  </div>
                  <div>
                    <h1 className="text-2xl font-black text-slate-900">Siva Prasad</h1>
                    <p className="text-xs font-bold text-slate-500">
                      Joined November 2026 • Sapphire League
                    </p>
                    <div className="flex items-center gap-2 mt-2">
                      <span className="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black">
                        2 Topics Mastered
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-black">
                        {xp} Total XP
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Daily Quests with Animated Progress Bars & Claimable Chests */}
              <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-4 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-black text-slate-900">Daily Quests</h2>
                  <span className="text-xs font-black uppercase text-amber-600">
                    Resets in 6 hours
                  </span>
                </div>

                <div className="space-y-4">
                  {quests.map((q) => {
                    const QuestIcon = q.icon;
                    const pct = Math.round((q.progress / q.target) * 100);
                    const isDone = q.progress >= q.target;

                    return (
                      <div
                        key={q.id}
                        className="p-4 rounded-2xl bg-slate-50 border-2 border-slate-200 flex items-center gap-4"
                      >
                        <div className="w-12 h-12 rounded-2xl bg-amber-100 border-b-4 border-amber-300 text-amber-600 flex items-center justify-center shrink-0">
                          <QuestIcon className="w-6 h-6" />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1.5">
                            <h3 className="font-extrabold text-sm text-slate-900 truncate">
                              {q.title}
                            </h3>
                            <span className="text-xs font-black text-slate-500">
                              {q.progress}/{q.target}
                            </span>
                          </div>
                          <div className="w-full h-3.5 bg-slate-200 rounded-full overflow-hidden p-0.5">
                            <div
                              className="h-full bg-amber-400 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Claim Gem Chest Button */}
                        {isDone && !q.claimed ? (
                          <button
                            onClick={() => handleClaimQuest(q.id, q.reward)}
                            className="px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 border-b-4 border-amber-600 text-amber-950 font-black text-xs uppercase flex items-center gap-1.5 animate-bounce shrink-0"
                          >
                            <Gift className="w-4 h-4" />
                            <span>+{q.reward} 💎</span>
                          </button>
                        ) : q.claimed ? (
                          <span className="px-3 py-2 rounded-xl bg-emerald-100 text-emerald-700 font-black text-xs shrink-0">
                            Claimed ✓
                          </span>
                        ) : (
                          <div className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-400 font-black text-xs shrink-0">
                            +{q.reward} 💎
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tactile Badges Shelf */}
              <div className="rounded-3xl bg-white border-2 border-slate-200 border-b-4 p-6">
                <h2 className="text-xl font-black text-slate-900 mb-4">Trophy Shelf</h2>
                <div className="grid grid-cols-3 gap-3 text-center">
                  {[
                    { name: 'Wildfire', desc: '5 Day Streak', color: 'bg-orange-500 border-orange-700', icon: Flame },
                    { name: 'Cloud Cadet', desc: 'First Module', color: 'bg-sky-500 border-sky-700', icon: Cloud },
                    { name: 'Sharpshooter', desc: '100% Quiz Score', color: 'bg-emerald-500 border-emerald-700', icon: Award }
                  ].map((b, i) => {
                    const BadgeIcon = b.icon;
                    return (
                      <div
                        key={i}
                        className="p-4 rounded-2xl bg-slate-50 border-2 border-slate-200 flex flex-col items-center hover:-translate-y-1 transition-transform"
                      >
                        <div
                          className={`w-14 h-14 rounded-2xl ${b.color} border-b-4 text-white flex items-center justify-center mb-2 shadow-sm`}
                        >
                          <BadgeIcon className="w-7 h-7" />
                        </div>
                        <p className="font-black text-xs sm:text-sm text-slate-900">{b.name}</p>
                        <p className="text-[11px] font-bold text-slate-400">{b.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ===================================================================== */}
      {/* MOBILE BOTTOM TACTILE TAB BAR                                         */}
      {/* ===================================================================== */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t-2 border-slate-200 px-2 py-2 flex items-center justify-around">
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-1 px-3 py-1.5 rounded-2xl border-2 transition-all ${
                isActive
                  ? `${tab.activeColor} border-b-4 font-black`
                  : 'border-transparent text-slate-400 font-bold'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] uppercase">{tab.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}