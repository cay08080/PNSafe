
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, AlertTriangle, ShieldAlert, History, Activity, Video, Eye, StopCircle, CheckCircle2, Loader2, Info, ShieldCheck, CarFront, Zap, ZapOff, TrainFront } from 'lucide-react';
import { analyzeFrame } from './services/geminiService';
import { VehicleState, AIAnalysis, ViolationRecord } from './types';
import AlarmSound from './components/AlarmSound';

const App: React.FC = () => {
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vehicleState, setVehicleState] = useState<VehicleState>(VehicleState.NONE);
  const [stopTimer, setStopTimer] = useState<number>(0);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [currentAnalysis, setCurrentAnalysis] = useState<AIAnalysis | null>(null);
  const [isAlarmActive, setIsAlarmActive] = useState(false);
  const [processingFrame, setProcessingFrame] = useState(false);
  const [motionLevel, setMotionLevel] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionCanvasRef = useRef<HTMLCanvasElement>(null);
  const prevFrameData = useRef<Uint8ClampedArray | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const stopStartTimeRef = useRef<number | null>(null);
  const hasMetStopRequirement = useRef<boolean>(false);
  const isViolationProcessing = useRef<boolean>(false);

  const detectMotion = (): number => {
    if (!videoRef.current || !motionCanvasRef.current) return 0;
    const ctx = motionCanvasRef.current.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 0;

    motionCanvasRef.current.width = 64; 
    motionCanvasRef.current.height = 48;
    ctx.drawImage(videoRef.current, 0, 0, 64, 48);
    
    const currentData = ctx.getImageData(0, 0, 64, 48).data;
    if (!prevFrameData.current) {
      prevFrameData.current = currentData;
      return 100;
    }

    let diff = 0;
    for (let i = 0; i < currentData.length; i += 4) {
      const currentAvg = (currentData[i] + currentData[i+1] + currentData[i+2]) / 3;
      const prevAvg = (prevFrameData.current[i] + prevFrameData.current[i+1] + prevFrameData.current[i+2]) / 3;
      if (Math.abs(currentAvg - prevAvg) > 35) diff++;
    }

    prevFrameData.current = currentData;
    return (diff / (64 * 48)) * 100;
  };

  const startCamera = async () => {
    setIsStarting(true);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1280 } },
        audio: false 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setIsMonitoring(true);
      }
    } catch (err: any) {
      setError("Câmera bloqueada.");
    } finally {
      setIsStarting(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current?.srcObject) {
      (videoRef.current.srcObject as MediaStream).getTracks().forEach(t => t.stop());
      videoRef.current.srcObject = null;
      setIsMonitoring(false);
    }
    if (frameIntervalRef.current) window.clearInterval(frameIntervalRef.current);
    resetMonitoringState();
  };

  const resetMonitoringState = () => {
    setVehicleState(VehicleState.NONE);
    setStopTimer(0);
    stopStartTimeRef.current = null;
    hasMetStopRequirement.current = false;
    isViolationProcessing.current = false;
  };

  const processAnalysis = useCallback((analysis: AIAnalysis) => {
    setCurrentAnalysis(analysis);
    if (!analysis.vehiclePresent) {
      if (vehicleState !== VehicleState.NONE && !isViolationProcessing.current) {
        resetMonitoringState();
      }
      return;
    }
    
    if (analysis.status === 'approaching') setVehicleState(VehicleState.APPROACHING);
    
    if (analysis.status === 'at_stop_line') {
      if (!analysis.isMoving) {
        if (stopStartTimeRef.current === null) {
          stopStartTimeRef.current = Date.now();
          setVehicleState(VehicleState.STOPPED);
        } else {
          const duration = Math.floor((Date.now() - stopStartTimeRef.current) / 1000);
          setStopTimer(duration);
          if (duration >= 3) hasMetStopRequirement.current = true;
        }
      } else if (stopStartTimeRef.current !== null && !hasMetStopRequirement.current) {
        // Se começou a se mover antes dos 3s na linha
        setStopTimer(0);
        stopStartTimeRef.current = null;
      }
    }

    if (analysis.status === 'crossing') {
      if (!hasMetStopRequirement.current && !isViolationProcessing.current) {
        isViolationProcessing.current = true;
        setIsAlarmActive(true);
        setVehicleState(VehicleState.VIOLATION);
        
        const canvas = canvasRef.current;
        if (canvas && videoRef.current) {
          canvas.width = 640; canvas.height = 480;
          canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0, 640, 480);
          const photo = canvas.toDataURL('image/jpeg', 0.8);
          
          setViolations(prev => [{
            id: Math.random().toString(36).substr(2, 9),
            timestamp: Date.now(),
            photoUrl: photo,
            vehicleType: analysis.vehicleType || 'Miniatura PN',
            durationStopped: stopTimer
          }, ...prev]);
        }

        setTimeout(() => {
          setIsAlarmActive(false);
          isViolationProcessing.current = false;
        }, 3000);
      } else if (hasMetStopRequirement.current) {
        setVehicleState(VehicleState.CROSSING);
      }
    }
  }, [vehicleState, stopTimer]);

  useEffect(() => {
    if (isMonitoring) {
      frameIntervalRef.current = window.setInterval(async () => {
        if (processingFrame) return;

        const motionIntensity = detectMotion();
        setMotionLevel(motionIntensity);

        // Otimização: Só chama a IA se houver movimento ou se estiver monitorando uma parada
        if (motionIntensity > 3 || vehicleState === VehicleState.STOPPED) {
          if (videoRef.current && canvasRef.current) {
            setProcessingFrame(true);
            const context = canvasRef.current.getContext('2d');
            canvasRef.current.width = 640;
            canvasRef.current.height = 480;
            context?.drawImage(videoRef.current, 0, 0, 640, 480);
            const base64 = canvasRef.current.toDataURL('image/jpeg', 0.5).split(',')[1];
            
            try {
              const analysis = await analyzeFrame(base64);
              processAnalysis(analysis);
            } catch (err) {
              console.error("Quota Exceeded:", err);
            } finally {
              setProcessingFrame(false);
            }
          }
        }
      }, 3000); 
    }
    return () => { if (frameIntervalRef.current) window.clearInterval(frameIntervalRef.current); };
  }, [isMonitoring, processAnalysis, processingFrame, vehicleState]);

  return (
    <div className="min-h-screen flex flex-col p-4 md:p-8 bg-[#020617] text-slate-100">
      <AlarmSound play={isAlarmActive} />
      
      {isAlarmActive && (
        <div className="fixed inset-0 pointer-events-none z-50 border-[20px] border-red-600/30 animate-pulse" />
      )}

      <header className="flex flex-col xl:flex-row items-center justify-between mb-10 gap-8 border-b border-slate-800/50 pb-10">
        <div className="flex items-center gap-6">
          <div className="bg-gradient-to-br from-red-600 to-red-800 p-5 rounded-3xl shadow-[0_0_50px_rgba(220,38,38,0.2)] border border-white/10">
            <ShieldAlert className="text-white" size={42} />
          </div>
          <div>
            <h1 className="text-5xl font-black text-white uppercase tracking-tighter leading-none italic">
              PN<span className="text-red-600">SAFE</span> AI
            </h1>
            <div className="flex items-center gap-3 mt-3">
               <div className={`w-3 h-3 rounded-full ${motionLevel > 3 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-700'}`} />
               <p className="text-xs text-slate-400 font-bold uppercase tracking-[0.2em]">
                 Monitoramento de Risco PN <span className="text-white">v3.5 - Lab Mode</span>
               </p>
            </div>
          </div>
        </div>
        
        <div className="flex flex-col sm:flex-row gap-4 w-full xl:w-auto">
          <div className="bg-slate-900/50 border border-slate-800 px-6 py-4 rounded-3xl flex flex-col justify-center">
            <div className="flex justify-between items-center mb-1 gap-4">
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Sensor Cinético</span>
              <span className="text-[10px] font-black text-emerald-500">{Math.round(motionLevel)}%</span>
            </div>
            <div className="w-32 h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${Math.min(motionLevel * 5, 100)}%` }} />
            </div>
          </div>

          <button 
            disabled={isStarting}
            onClick={isMonitoring ? stopCamera : startCamera}
            className={`px-10 py-5 rounded-3xl font-black transition-all flex items-center justify-center gap-4 text-lg tracking-tight active:scale-95 shadow-xl ${
              isMonitoring ? 'bg-slate-900 text-red-500 border border-red-500/30' : 'bg-red-600 text-white hover:bg-red-500 shadow-red-600/20'
            }`}
          >
            {isStarting ? <Loader2 className="animate-spin" size={24} /> : isMonitoring ? <ZapOff size={24} /> : <Zap size={24} />}
            {isMonitoring ? 'PARAR MONITOR' : 'INICIAR TESTE PN'}
          </button>
        </div>
      </header>

      <main className="grid grid-cols-1 xl:grid-cols-12 gap-10 flex-1">
        <div className="xl:col-span-8 flex flex-col gap-8">
          <div className="relative rounded-[4rem] overflow-hidden bg-black aspect-video border-[6px] border-slate-900 shadow-2xl group ring-1 ring-white/5">
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            
            {/* Linha Vermelha de Parada PN */}
            <div className="absolute inset-x-0 bottom-[25%] h-1 bg-red-600/20 flex items-center justify-center">
               <div className="w-full h-[2px] bg-red-600 shadow-[0_0_25px_rgba(220,38,38,1)] animate-pulse" />
               <div className="absolute -top-5 bg-red-600 text-white text-[10px] font-black px-6 py-2 rounded-full uppercase tracking-[0.4em]">
                  LINHA DE PARADA OBRIGATÓRIA (3s)
               </div>
            </div>

            {!isMonitoring && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 backdrop-blur-xl">
                <div className="p-14 rounded-full bg-slate-900 border border-slate-800">
                  <CarFront size={80} className="text-slate-700" />
                </div>
                <h3 className="text-2xl font-black text-slate-500 uppercase tracking-widest mt-8">Monitor em Standby</h3>
                <p className="text-slate-600 font-bold mt-2 text-xs uppercase tracking-widest">Aguardando miniatura para teste...</p>
              </div>
            )}

            {processingFrame && (
              <div className="absolute top-8 right-8 bg-black/80 backdrop-blur-xl px-6 py-3 rounded-full border border-white/10 flex items-center gap-3 animate-in fade-in zoom-in">
                <Loader2 className="animate-spin text-red-500" size={18} />
                <span className="text-xs font-black uppercase tracking-widest text-white">Análise de Risco...</span>
              </div>
            )}

            <div className="absolute top-8 left-8 flex flex-col gap-4 pointer-events-none">
              <div className={`px-10 py-6 rounded-[2.5rem] backdrop-blur-2xl border-2 transition-all duration-500 ${
                vehicleState === VehicleState.VIOLATION ? 'bg-red-600/40 border-red-500 shadow-[0_0_30px_rgba(239,68,68,0.4)]' :
                vehicleState === VehicleState.STOPPED ? 'bg-emerald-600/40 border-emerald-500 shadow-[0_0_30px_rgba(16,185,129,0.4)]' :
                'bg-slate-900/80 border-slate-700'
              }`}>
                <p className="text-[10px] font-black opacity-60 uppercase mb-2 tracking-widest">Estado da Travessia</p>
                <div className="flex items-center gap-4">
                  {vehicleState === VehicleState.STOPPED && <Activity className="text-emerald-400 animate-pulse" size={24} />}
                  <p className="text-3xl font-black uppercase tracking-tighter">
                    {vehicleState === VehicleState.VIOLATION ? 'VIOLAÇÃO! NÃO PAROU' :
                     vehicleState === VehicleState.STOPPED ? `CONTAGEM: ${stopTimer} / 3s` :
                     currentAnalysis?.vehiclePresent ? 'MINIATURA EM FOCO' : 'VARREDURA ATIVA'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            <MetricCard label="Status API" value={motionLevel > 3 ? "Processando" : "Economia"} color={motionLevel > 3 ? "text-amber-400" : "text-emerald-500"} icon={<Zap size={18} />} />
            <MetricCard label="Alvo Detectado" value={currentAnalysis?.vehicleType || "Vazio"} color="text-red-500" icon={<CarFront size={18} />} />
            <MetricCard label="Ciclo" value="3s" color="text-slate-400" icon={<Activity size={18} />} />
            <MetricCard label="Infrações PN" value={violations.length} color="text-red-600" icon={<AlertTriangle size={18} />} />
          </div>
        </div>

        <div className="xl:col-span-4 flex flex-col h-[700px] xl:h-auto bg-slate-900/20 rounded-[3rem] border border-slate-800/50 overflow-hidden backdrop-blur-3xl shadow-2xl">
          <div className="p-10 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <History size={28} className="text-red-500" />
              <h2 className="font-black text-white uppercase tracking-[0.2em] text-lg">Log de Evidências</h2>
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto p-8 space-y-6 custom-scrollbar">
            {violations.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center opacity-10">
                <ShieldCheck size={80} className="mb-6" />
                <p className="text-xs font-black uppercase tracking-[0.3em] text-center">Travessia Segura<br/>Sem Infrações</p>
              </div>
            ) : (
              violations.map(v => (
                <div key={v.id} className="bg-slate-900 p-6 rounded-[2.5rem] border border-slate-800 group hover:border-red-500/30 transition-all shadow-xl">
                  <div className="flex gap-6">
                    <div className="w-24 h-24 rounded-3xl overflow-hidden bg-black shrink-0 border border-slate-800 relative">
                       <img src={v.photoUrl} alt="Evidence" className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-all duration-500" />
                       <div className="absolute inset-0 bg-red-600/10 mix-blend-overlay" />
                    </div>
                    <div className="flex flex-col justify-between py-1 min-w-0">
                      <div>
                        <span className="text-[10px] font-black text-red-500 uppercase italic tracking-widest">Violação na PN</span>
                        <p className="text-lg font-black text-white truncate uppercase leading-tight mb-1">{v.vehicleType}</p>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest flex items-center gap-2">
                           Parou apenas: <span className="text-red-500 font-black">{v.durationStopped}s</span>
                        </p>
                      </div>
                      <p className="text-[9px] text-slate-600 font-black mt-3">{new Date(v.timestamp).toLocaleString()}</p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>

      <footer className="mt-10 pt-8 border-t border-slate-800/50 flex flex-col sm:flex-row justify-between items-center gap-4 text-[10px] font-black uppercase tracking-[0.4em] text-slate-700">
        <p>© 2025 PNSAFE ANALYTICS - MODO DE TESTE COM MINIATURAS ATIVO</p>
        <div className="flex items-center gap-4 italic opacity-50">
           <Info size={14} /> Foco: Modelos Hot Wheels / Miniature Cars
        </div>
      </footer>

      <canvas ref={canvasRef} className="hidden" />
      <canvas ref={motionCanvasRef} className="hidden" />
    </div>
  );
};

const MetricCard = ({ label, value, color, icon }: any) => (
  <div className="bg-slate-900/40 p-6 rounded-[2.5rem] border border-slate-800 hover:border-slate-700 transition-all shadow-lg group">
    <div className="flex items-center gap-3 mb-3 text-slate-500 group-hover:text-slate-400 transition-colors">
      {icon}
      <p className="text-[10px] font-black uppercase tracking-widest">{label}</p>
    </div>
    <p className={`text-2xl font-black truncate tracking-tighter ${color}`}>{value}</p>
  </div>
);

export default App;
