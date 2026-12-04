import { useEffect, useState } from 'react';
import { getToken, setToken, setUnauthorizedHandler } from './api/client';
import { Desk } from './components/Desk';
import { Login } from './components/Login';

export function App() {
  const [token, setTok] = useState<string | null>(() => getToken());
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setTok(null);
      setNotice('The server rejected the token. Enter it again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  if (!token)
    return (
      <Login
        notice={notice}
        onToken={(t) => {
          setToken(t);
          setTok(t);
          setNotice(null);
        }}
      />
    );
  return (
    <Desk
      key={token}
      onLogout={() => {
        setToken(null);
        setTok(null);
      }}
    />
  );
}
