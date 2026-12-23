import axios from 'axios';
import { URL } from './config.js';

// The sign-in cookie only travels when requests are sent with credentials.
axios.defaults.withCredentials = true;

export const getUsername = () => axios.get(`${URL}/api/session/`).then((response) => response.data.username);
export const signIn = (username, password) => axios.post(`${URL}/api/login/`, { username, password });
export const signOut = () => axios.post(`${URL}/api/logout/`);

// Calls back when the server says the sign-in is no longer valid. Returns a function that stops listening.
export function onSignedOut(callback) {
  const id = axios.interceptors.response.use(undefined, (error) => {
    if (error.response?.status === 401) callback();
    return Promise.reject(error);
  });
  return () => axios.interceptors.response.eject(id);
}
