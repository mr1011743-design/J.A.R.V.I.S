import React, { useState, useRef, useCallback } from 'react';
// FIX: Removed 'LiveSession' from import as it is not an exported member of '@google/genai'.
import { GoogleGenAI, LiveServerMessage, Modality, Type, FunctionDeclaration } from '@google/genai';
import { AssistantStatus } from '../types';
import { playSongOnYoutube, searchWeb, setAlarm, makePhoneCall, getCurrentTime, tellJoke } from '../services/actionsService';
import { createBlob, decode, decodeAudioData } from '../utils/audioUtils';

const API_KEY = process.env.API_KEY; 

const ai = new GoogleGenAI({ apiKey: API_KEY });

// FIX: Inferred LiveSession type from the return type of ai.live.connect.
type LiveSession = Awaited<ReturnType<typeof ai.live.connect>>;

const functionDeclarations: FunctionDeclaration[] = [
  {
    name: 'playSongOnYoutube',
    parameters: {
      type: Type.OBJECT,
      description: 'Searches for and plays a song on YouTube.',
      properties: {
        query: {
          type: Type.STRING,
          description: 'The name of the song and optionally the artist. For example, "Bohemian Rhapsody by Queen".',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'searchWeb',
    parameters: {
        type: Type.OBJECT,
        description: 'Performs a web search using Google.',
        properties: {
            query: {
                type: Type.STRING,
                description: 'The search query.'
            }
        },
        required: ['query']
    }
  },
  {
    name: 'setAlarm',
    parameters: {
        type: Type.OBJECT,
        description: 'Sets an alarm or timer that will trigger a browser alert.',
        properties: {
            delayInSeconds: {
                type: Type.NUMBER,
                description: 'The time in seconds from now when the alarm should go off.'
            },
            label: {
                type: Type.STRING,
                description: 'A short label or name for the alarm.'
            }
        },
        required: ['delayInSeconds']
    }
  },
  {
    name: 'makePhoneCall',
    parameters: {
        type: Type.OBJECT,
        description: 'Simulates making a phone call to a contact.',
        properties: {
            contact: {
                type: Type.STRING,
                description: 'The name or number of the person to call.'
            }
        },
        required: ['contact']
    }
  },
  {
    name: 'getCurrentTime',
    parameters: {
        type: Type.OBJECT,
        description: 'Gets the current local time.',
        properties: {},
    }
  },
  {
    name: 'tellJoke',
    parameters: {
        type: Type.OBJECT,
        description: 'Tells a random, family-friendly joke.',
        properties: {},
    }
  }
];


export const useJarvis = () => {
  const [status, setStatus] = useState<AssistantStatus>(AssistantStatus.IDLE);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  const sessionRef = useRef<LiveSession | null>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const stopAudioPlayback = () => {
    outputSourcesRef.current.forEach(source => {
      source.stop();
    });
    outputSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  };

  const handleMessage = async (message: LiveServerMessage) => {
      if (message.serverContent) {
        if (message.serverContent.outputTranscription) {
          setStatus(AssistantStatus.SPEAKING);
        }
        
        // FIX: Added optional chaining to `parts` and `inlineData` to prevent crash on messages without audio.
        const audioData = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
        if (audioData && outputAudioContextRef.current) {
          const audioContext = outputAudioContextRef.current;
          nextStartTimeRef.current = Math.max(nextStartTimeRef.current, audioContext.currentTime);
          const audioBuffer = await decodeAudioData(decode(audioData), audioContext, 24000, 1);
          const source = audioContext.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(audioContext.destination);
          source.addEventListener('ended', () => {
            outputSourcesRef.current.delete(source);
          });
          source.start(nextStartTimeRef.current);
          nextStartTimeRef.current += audioBuffer.duration;
          outputSourcesRef.current.add(source);
        }

        if (message.serverContent.interrupted) {
          stopAudioPlayback();
        }
      }

      if (message.toolCall) {
        setStatus(AssistantStatus.THINKING);
        for (const fc of message.toolCall.functionCalls) {
          if (!fc.args) continue;

          let result = '';
          
          switch (fc.name) {
            case 'playSongOnYoutube':
              result = playSongOnYoutube((fc.args as { query: string }).query);
              break;
            case 'searchWeb':
              result = searchWeb((fc.args as { query: string }).query);
              break;
            case 'setAlarm':
              const { delayInSeconds, label } = fc.args as { delayInSeconds: number, label?: string };
              result = setAlarm(delayInSeconds, label);
              break;
            case 'makePhoneCall':
              result = makePhoneCall((fc.args as { contact: string }).contact);
              break;
            case 'getCurrentTime':
              result = getCurrentTime();
              break;
            case 'tellJoke':
              result = tellJoke();
              break;
            default:
              result = `Unknown function call: ${fc.name}`;
          }

          sessionRef.current?.sendToolResponse({
              functionResponses: {
                  id: fc.id,
                  name: fc.name,
                  response: { result },
              }
          });
        }
      }
  };

  const stop = useCallback(() => {
    try {
      setStatus(AssistantStatus.IDLE);
      streamRef.current?.getTracks().forEach(track => track.stop());
      
      if (scriptProcessorRef.current && inputAudioContextRef.current?.destination) {
          scriptProcessorRef.current.disconnect(inputAudioContextRef.current.destination);
      }
      
      inputAudioContextRef.current?.close().catch(console.error);
      outputAudioContextRef.current?.close().catch(console.error);
      sessionRef.current?.close();
    } catch (error) {
        console.error("Error during stop:", error);
    } finally {
        // Ensure all state is reset, even if there was an error during cleanup.
        setAnalyserNode(null);
        streamRef.current = null;
        scriptProcessorRef.current = null;
        inputAudioContextRef.current = null;
        outputAudioContextRef.current = null;
        sessionRef.current = null;
        stopAudioPlayback();
    }
  }, []);

  // FIX: Reworked to prevent creating multiple MediaStreamSources from the same stream,
  // which was causing a crash. The audio graph is now set up correctly.
  const start = useCallback(async () => {
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      setStatus(AssistantStatus.LISTENING);
      
      const inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      inputAudioContextRef.current = inputAudioContext;

      outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      // Create the source node ONCE.
      const source = inputAudioContext.createMediaStreamSource(streamRef.current);
      
      // Connect the analyser for visualization.
      const analyser = inputAudioContext.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      setAnalyserNode(analyser);

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
          onopen: () => {
            if (!inputAudioContextRef.current) return;
            
            // Now that the session is open, create and connect the script processor.
            const scriptProcessor = inputAudioContextRef.current.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;
            
            scriptProcessor.onaudioprocess = (event: AudioProcessingEvent) => {
              const inputData = event.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              // CRITICAL: Ensure the session promise has resolved before sending data.
              sessionPromise.then(session => {
                session.sendRealtimeInput({ media: pcmBlob });
              }).catch(e => console.error("Error sending audio data:", e));
            };

            // Connect the single source to the processor, and the processor to the destination.
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContextRef.current.destination);
          },
          onmessage: handleMessage,
          onerror: (e: ErrorEvent) => {
            console.error('API Error:', e);
            setStatus(AssistantStatus.ERROR);
            stop();
          },
          onclose: (e: CloseEvent) => {
            stop();
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations }],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } }
          },
          systemInstruction: 'You are Jarvis, a witty, sophisticated, and helpful AI assistant. You can search the web, play songs on YouTube, set alarms, make simulated phone calls, tell jokes, and get the current time. Keep your responses concise and to the point.'
        }
      });
      
      sessionRef.current = await sessionPromise;

    } catch (error) {
      console.error('Failed to start assistant:', error);
      setStatus(AssistantStatus.ERROR);
    }
  }, [stop]);

  return { status, start, stop, analyserNode };
};