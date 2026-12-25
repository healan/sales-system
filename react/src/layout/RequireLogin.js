import React, { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getUsername, onSignedOut } from '../api.js';
import Chat from './Chat.js';

// Wraps every screen that needs a sign-in. The server checks each request as well.
export default function RequireLogin() {
  const location = useLocation();
  const [status, setStatus] = useState('checking'); // checking, in, out, expired

  useEffect(() => {
    const stop = onSignedOut(() => setStatus('expired'));
    getUsername()
      .then((username) => setStatus(username ? 'in' : 'out'))
      .catch(() => setStatus((current) => (current === 'checking' ? 'in' : current))); // the screen itself reports that the server is unreachable
    return stop;
  }, []);

  if (status === 'checking') return null;
  if (status !== 'in') return <Navigate to="/" replace state={{ from: location.pathname, expired: status === 'expired' }} />;
  return <><Outlet /><Chat /></>;
}
