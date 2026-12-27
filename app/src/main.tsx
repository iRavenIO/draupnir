import '@iraven/odin-ui/tokens.css';
import './look.css';

import { start } from './boot/start';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no root element.');

void start(root);
