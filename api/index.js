import bundle from './_bundle.cjs';

const app = bundle?.default || bundle?.app || bundle;
export default app;
