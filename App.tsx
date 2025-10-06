import React from 'react';
import { useJarvis } from './hooks/useJarvis';
import { AssistantStatus } from './types';
import Visualizer from './components/Visualizer';
import { MicIcon } from './components/icons/MicIcon';
import { CloseIcon } from './components/icons/CloseIcon';

const App: React.FC = () => {
  const {
    status,
    start,
    stop,
    analyserNode,
  } = useJarvis();

  const isListening = status !== AssistantStatus.IDLE;

  return (
    <div className="bg-zinc-900 text-white h-screen w-full flex flex-col items-center justify-center font-mono overflow-hidden">
      <main className="w-full flex-grow flex items-center justify-center relative">
        <Visualizer analyserNode={analyserNode} status={status} />
      </main>

      <footer className="w-full flex flex-col items-center pb-8 pt-4 z-10">
        <div className="w-full flex justify-between items-center max-w-[200px] mb-4">
          <button
            onClick={stop}
            className={`p-4 rounded-full bg-white/10 transition-all duration-300 hover:bg-white/20 ${isListening ? 'opacity-100 scale-100' : 'opacity-0 scale-90'}`}
            disabled={!isListening}
            aria-label="Stop Assistant"
          >
            <CloseIcon className="w-6 h-6 text-white" />
          </button>
          
          <button
            onClick={start}
            className="p-4 rounded-full bg-white/10 transition-opacity duration-300 disabled:opacity-40 hover:bg-white/20"
            disabled={isListening}
            aria-label="Start Assistant"
          >
            <MicIcon className="w-6 h-6 text-white" />
          </button>
        </div>
        <p className="text-gray-600 text-sm">made by shiva sooryavanshi</p>
      </footer>
    </div>
  );
};

export default App;