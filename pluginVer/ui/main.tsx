import './validation';
import Providers from './Providers';
import {createRoot} from 'react-dom/client';
import Workbench from './Workbench';

createRoot(document.getElementById('root')!).render(<Providers><Workbench /></Providers>);
