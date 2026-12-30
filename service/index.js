import {api} from "./api.js";
export default {fetch(request,env){return api(request,env.DB)}}
