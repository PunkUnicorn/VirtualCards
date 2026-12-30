// Preloaded into the server with `node -r`. Makes `new Date()` always give TEST_DATE.
const RealDate = Date;

global.Date = class extends RealDate {
    constructor(...args) {
        super(...(args.length ? args : [process.env.TEST_DATE]));
    }
};
