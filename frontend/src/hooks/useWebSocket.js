import { useEffect, useRef, useState } from 'react';

export function useWebSocket(authToken = null) {
  const [buses, setBuses] = useState([]);
  const [status, setStatus] = useState('CONNECTING');
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const tokenRef = useRef(authToken);

  // Update token ref when it changes
  useEffect(() => {
    tokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    let isMounted = true;

    function connect() {
      if (!isMounted) return;
      setStatus('CONNECTING');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Use window.location.host so Vite proxy / ws works on localhost, ngrok, or production
      let targetUrl = `${protocol}//${window.location.host}/ws/bus-tracker`;

      // Add auth token as query parameter if provided
      if (tokenRef.current) {
        targetUrl += `?token=${encodeURIComponent(tokenRef.current)}`;
      }

      try {
        const ws = new WebSocket(targetUrl);

        ws.onopen = () => {
          if (!isMounted) {
            ws.close();
            return;
          }
          setStatus('CONNECTED');
          reconnectAttemptRef.current = 0; // Reset on successful connection
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            const data = JSON.parse(event.data);
            setBuses(data);
          } catch (e) {
            console.error('Failed to parse WebSocket message:', e);
          }
        };

        ws.onclose = (event) => {
          if (!isMounted) return;
          setStatus('DISCONNECTED');
          // Exponential backoff: 3s, 6s, 12s, max 30s
          const delay = Math.min(3000 * Math.pow(2, reconnectAttemptRef.current), 30000);
          reconnectAttemptRef.current += 1;
          reconnectTimeoutRef.current = setTimeout(() => {
            if (isMounted) connect();
          }, delay);
        };

        ws.onerror = () => {
          // Handled gracefully in onclose
        };

        wsRef.current = ws;
      } catch (err) {
        console.warn('WebSocket connection error:', err);
        setStatus('DISCONNECTED');
      }
    }

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        const socket = wsRef.current;
        wsRef.current = null;
        if (socket.readyState === WebSocket.OPEN) {
          socket.close();
        } else if (socket.readyState === WebSocket.CONNECTING) {
          socket.onopen = () => {
            try { socket.close(); } catch (e) {}
          };
          socket.onerror = () => {};
          socket.onclose = () => {};
        }
      }
    };
  }, []);

  return { buses, status };
}