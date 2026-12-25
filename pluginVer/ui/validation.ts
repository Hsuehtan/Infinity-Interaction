import {config} from 'zod';

// The local viewer allows only bundled scripts. Avoid Zod probing Function().
config({jitless:true});
