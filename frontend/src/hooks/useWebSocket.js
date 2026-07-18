import { useEffect, useRef, useState } from 'react';

export function useWebSocket() {
  const [buses, setBuses] = useState([]);
  const [status, setStatus] = useState('CONNECTING');
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  useEffect(() => {
    console.log("🛠️ [useWebSocket] Hook initialized!");

    function connect() {
      setStatus('CONNECTING');
      
      const targetUrl = 'ws://localhost:8080/ws/bus-tracker';
      console.log("🚀 [useWebSocket] Attempting to connect EXACTLY to :", targetUrl);

      const ws = new WebSocket(targetUrl);

      ws.onopen = () => {
        console.log("✅ [useWebSocket] Connection SUCCESSFUL to :", targetUrl);
        setStatus('CONNECTED');
      };

      ws.onmessage = (event) => {
        console.log("📩 [useWebSocket] Message received :", event.data);
        try {
          const data = JSON.parse(event.data);
          setBuses(data);
        } catch (e) {
          console.error('❌ [useWebSocket] Failed to parse message :', e);
        }
      };

      ws.onclose = (event) => {
        // Only log closure warnings if it wasn't an intentional cleanup
        if (wsRef.current === ws) {
          console.warn(`⚠️ [useWebSocket] Connection CLOSED. Code: ${event.code}, Reason: ${event.reason}`);
          setStatus('DISCONNECTED');
          reconnectTimeoutRef.current = setTimeout(() => {
            console.log("🔄 [useWebSocket] Attempting to reconnect...");
            connect();
          }, 3000);
        }
      };

      ws.onerror = (err) => {
        console.error('❌ [useWebSocket] WebSocket Error object :', err);
        // Let onclose handle the reconnection logic
      };

      wsRef.current = ws;
    }

    connect();

    return () => {
      console.log("🧹 [useWebSocket] Cleaning up connection...");
      
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }

      if (wsRef.current) {
        const temporaryWs = wsRef.current;
        wsRef.current = null; // Clear reference first to prevent close listener loops
        
        // FIX: Check readyState to prevent "closed before established" error
        if (temporaryWs.readyState === WebSocket.CONNECTING) {
          // If still connecting, wait for it to open before closing
          temporaryWs.onopen = () => {
            temporaryWs.close();
          };
        } else if (temporaryWs.readyState === WebSocket.OPEN) {
          temporaryWs.close();
        }
      }
    };
  }, []); // Empty dependency array keeps the connection alive across parent re-renders

  return { buses, status };
}