import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.js';
import {animateTabIcon} from './tab-icon.js';
const stopTabIcon=animateTabIcon();
if(import.meta.hot)import.meta.hot.dispose(stopTabIcon);
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
