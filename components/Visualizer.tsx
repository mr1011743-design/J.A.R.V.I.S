import React, { useRef, useEffect } from 'react';
import { AssistantStatus } from '../types';

interface VisualizerProps {
  analyserNode: AnalyserNode | null;
  status: AssistantStatus;
}

const Visualizer: React.FC<VisualizerProps> = ({ analyserNode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationFrameId = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const NUM_PARTICLES = 2500;
    const RADIUS = 150;
    const particles: any[] = [];

    for (let i = 0; i < NUM_PARTICLES; i++) {
        const phi = Math.acos(-1 + (2 * i) / NUM_PARTICLES);
        const theta = Math.sqrt(NUM_PARTICLES * Math.PI) * phi;
        const x = RADIUS * Math.cos(theta) * Math.sin(phi);
        const y = RADIUS * Math.sin(theta) * Math.sin(phi);
        const z = RADIUS * Math.cos(phi);
        particles.push({ x, y, z, ox: x, oy: y, oz: z });
    }

    let rotation = 0;
    const bufferLength = analyserNode ? analyserNode.frequencyBinCount : 0;
    const dataArray = analyserNode ? new Uint8Array(bufferLength) : new Uint8Array(0);

    const resizeCanvas = () => {
        const { devicePixelRatio = 1 } = window;
        const { width, height } = canvas.getBoundingClientRect();
        canvas.width = width * devicePixelRatio;
        canvas.height = height * devicePixelRatio;
        ctx.scale(devicePixelRatio, devicePixelRatio);
    };
    
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const draw = () => {
      animationFrameId.current = requestAnimationFrame(draw);
      
      const { width, height } = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, width, height);

      if (analyserNode) {
        analyserNode.getByteFrequencyData(dataArray);
      }
      
      rotation += 0.001;

      particles.forEach((p, i) => {
        const rotX = p.ox * Math.cos(rotation) - p.oz * Math.sin(rotation);
        const rotZ = p.ox * Math.sin(rotation) + p.oz * Math.cos(rotation);
        p.x = rotX;
        p.z = rotZ;

        let displacement = 0;
        if (analyserNode) {
            const k = (i * 10) % bufferLength; 
            displacement = Math.pow(dataArray[k] / 255, 3) * 35;
        }

        const currentRadius = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
        if (currentRadius > 0) {
            const ratio = (RADIUS + displacement) / currentRadius;
            p.x *= ratio;
            p.y *= ratio;
            p.z *= ratio;
        }

        const FOCAL_LENGTH = 400;
        const scale = FOCAL_LENGTH / (FOCAL_LENGTH + p.z);
        const projX = p.x * scale + width / 2;
        const projY = p.y * scale + height / 2;
        
        const size = Math.max(0, scale * 1.2);
        const alpha = Math.max(0.1, scale * 0.7);

        ctx.beginPath();
        ctx.arc(projX, projY, size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(209, 213, 219, ${alpha})`;
        ctx.fill();
      });
    };
    
    draw();

    return () => {
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
      }
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [analyserNode]);


  return (
    <div className={`absolute inset-0 w-full h-full`}>
        <canvas ref={canvasRef} className="w-full h-full" />
    </div>
  );
};

export default Visualizer;