import React from 'react';
import {createRoot} from 'react-dom/client';
import {ModalFocus} from './ModalFocus';
import {App} from './App';
import './style.css';
import './workplace.css';
createRoot(document.getElementById('root')!).render(<><ModalFocus/><App/></>);
