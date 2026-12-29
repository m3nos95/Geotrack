// ══════════════════════════════════════════════════════════════
// ROLE / USER SYSTEM
// ══════════════════════════════════════════════════════════════

const ROLE_DEFS = {
  admin:         { label: 'Administrator',    color: '#e09848', tabs: ['home','projects','dashboard','fieldhub','coredrill','labhub','conchub','etickets','hotmix','precast','chemlab','appsources','r18'] },
  section_admin: { label: 'Section Admin',    color: '#fb923c', tabs: [] }, // tabs come from restricted_hubs
  field:         { label: 'Field Technician', color: '#60a5fa', tabs: ['projects','fieldhub','coredrill','labarrival','scan','etickets','r18'] },
  lab:           { label: 'Lab Technician',   color: '#34d399', tabs: ['projects','dashboard','labhub','labarrival','soillab','etickets','r18'] },
  concrete:      { label: 'Concrete Tech',    color: '#a78bfa', tabs: ['projects','conchub','concrete','etickets','r18'] },
  supplier:      { label: 'Concrete Supplier', color: '#d4a017', tabs: ['concrete'] },
  pm:            { label: 'Project Manager',  color: '#4a90e2', tabs: ['projects'] },
  ccrl:          { label: 'CCRL Assessor',    color: '#0f6e6a', tabs: ['r18'] },
  core:          { label: 'Core Driller',     color: '#a855f7', tabs: ['coredrill'] },
  consultant:    { label: 'Consultant',       color: '#14b8a6', tabs: ['projects'] },
};
const ROLE_HOME = { admin:'home', section_admin:'home', field:'home', lab:'home', concrete:'home', supplier:'concrete', pm:'projects', ccrl:'r18', core:'coredrill', consultant:'projects' };

// A core-only user sees the Core Drill module and nothing else (UI guard; RLS enforces the data side).
function coreOnlyUser(user) {
  const u = user || (typeof currentUser === 'object' ? currentUser : null);
  return !!(u && u.role === 'core');
}

function ccrlAssessor() {
  return !!(currentUser && currentUser.role === 'ccrl');
}

function ccrlWriteName(name) {
  return /(?:^|_)(?:save|delete|approve|import|edit|add|remove|move|restore|attach|sync|setEquipment|openAdd|openEdit|openEquipmentModal|openEquipmentImport|openFormBuilder|openComplete|openPerform|applyEquipment)/i.test(String(name || ''));
}

function guardCcrlWrite(name, fn) {
  if (typeof fn !== 'function' || fn._ccrlGuarded) return fn;
  const wrapped = function() {
    if (ccrlAssessor() && ccrlWriteName(name)) {
      if (typeof showToast === 'function') showToast('CCRL assessors can look at R-18. They cannot change records.');
      return Promise.resolve();
    }
    return fn.apply(this, arguments);
  };
  wrapped._ccrlGuarded = true;
  return wrapped;
}

function lockCcrlR18Writes() {
  Object.keys(window).forEach((key) => {
    if (key.indexOf('r18_') !== 0 || !ccrlWriteName(key)) return;
    const fn = window[key];
    if (typeof fn !== 'function') return;
    window[key] = guardCcrlWrite(key, fn);
  });
}

// ── Load custom teams from localStorage and extend ROLE_DEFS ───
function loadCustomTeams() {
  try {
    const stored = JSON.parse(localStorage.getItem('st_custom_teams') || '[]');
    stored.forEach(t => {
      if (t.id && !ROLE_DEFS[t.id]) {
        ROLE_DEFS[t.id] = { label: t.name, color: t.color || '#94a3b8', tabs: t.tabs || [], custom: true };
        ROLE_HOME[t.id] = 'home';
      }
    });
    return stored;
  } catch(e) { return []; }
}
loadCustomTeams();

let currentUser = null;

// ── Default users ──────────────────────────────────────────────
async function getUsers() {
  if (_stUsersCache) return _stUsersCache;
  if (db && currentUser?.role !== 'supplier') {
    try {
      const { data, error } = await db.from('st_users').select('*').order('created_at', { ascending: true });
      if (error) throw error;
      let users = data || [];
      if (!users.length) {
        // Seed default admin on first run
        const now = new Date().toISOString();
        const def = { id: 'default-admin', name: 'Administrator', role: 'admin', pin_hash: '', recovery: '', initials: 'AD', color: '#e09848', created_at: now, updated_at: now };
        await db.from('st_users').upsert(def, { onConflict: 'id' });
        users = [{ id:'default-admin', name:'Administrator', role:'admin', pin_hash:'', recovery:'', initials:'AD', color:'#e09848' }];
      }
      _stUsersCache = _mergeHubRestrictions(users);
      // Cache for offline sign-in
      try { localStorage.setItem('st_users', JSON.stringify(users.map(sanitizeUserForStorage))); } catch(e) {}
      return _stUsersCache;
    } catch (e) {
      console.warn('getUsers: Supabase error, falling back to localStorage:', e);
    }
  }
  // Fallback to localStorage (offline / not yet connected)
  try {
    const u = JSON.parse(localStorage.getItem('st_users') || '[]');
    if (!u.length) {
      const def = [{ id:'default-admin', name:'Administrator', role:'admin', pin_hash:'', initials:'AD', color:'#e09848' }];
      localStorage.setItem('st_users', JSON.stringify(def));
      _stUsersCache = _mergeHubRestrictions(def);
      return _stUsersCache;
    }
    _stUsersCache = _mergeHubRestrictions(u);
    return _stUsersCache;
  } catch { return []; }
}

// Every row in one upsert must have the same keys. A new person only has
// name and role, while saved people also have pin_hash and assigned_tech_ids.
// Supabase rejects that mix (PGRST102) and the name vanishes on the next load.
function stUserRow(u, now) {
  return {
    id: u.id,
    name: (u.name || '').trim(),
    role: u.role || 'field',
    pin_hash: u.pin_hash ?? null,
    recovery: u.recovery ?? '',
    initials: u.initials ?? '',
    color: u.color ?? null,
    can_approve_reports: !!u.can_approve_reports,
    restricted_hubs: u.restricted_hubs ?? null,
    assigned_tech_ids: Array.isArray(u.assigned_tech_ids) ? u.assigned_tech_ids : [],
    created_at: u.created_at || now,
    updated_at: now,
  };
}

async function saveUsers(users) {
  const now = new Date().toISOString();
  const rows = users.map(u => stUserRow(u, now));
  if (db) {
    try {
      const { error } = await db.from('st_users').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
    } catch (e) {
      console.warn('saveUsers:', e);
      return { ok: false, error: e };
    }
  }
  _stUsersCache = _mergeHubRestrictions(rows);
  try {
    localStorage.setItem('st_users', JSON.stringify(rows.map(sanitizeUserForStorage)));
  } catch(e) {}
  return { ok: true };
}

// ── Show login overlay ─────────────────────────────────────────
// Lab definitions for the two-step login picker
const LAB_PICKER = [
  { role: 'admin',    label: 'Administration', ic: 'settings', icon: '',  img: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAJYAlgDASIAAhEBAxEB/8QAHQAAAgIDAQEBAAAAAAAAAAAAAAECBAMFBgcICf/EAFUQAAIBAwEFAwcIBQkDCgYDAAABAgMEEQUGEiExQVFhcQcTInKBkrEUMjM0UpGhwSNCU1RiJDVzgqKy0eHwFSZDCBYlNkRjZHSzwhc3daPS8YOT4v/EABgBAQEBAQEAAAAAAAAAAAAAAAABAgME/8QAHxEBAQEBAQADAQEBAQAAAAAAAAERAjESIVEDQRNx/9oADAMBAAIRAxEAPwD5uBcgA97gEMAAADAALIwAA6CYwYCQwTEwAMgADEAwAaYsAA8gJDyAAAgGAIAHkQANB0AMgADREaY0SExAA0MiMaABAUMBATQ8gwENDJZ4ERDRLImxdQGhgHiHUaAQ+oi6GGRA2TQxMAAMAAxAmMQF0MQATQBkAAAFkFzAYAJgJjQAgGAAigBBkAEJkhPmBEYxEAgAAAAGgEMAAMgIAAYgAOo2Z7W0q3LbgsQXOcuCRcjG2tvo4+eqfalyXgiyaapW9rWr/R0219p8F95aWnwh9Pcwj3RW8yVSvUqfPk8di4IgXImpxoWUefnpvxSJbln+7yfjMxJDKJtWnS2fvsFG0/dn77IDwBPdtP3aXvsW5afu0vfZEAJONp+7P32NRtP3Z++yA0gJONp+7P32G5aZ+ry99iI4AnuWn7tL32PdtP3aXvsghgTULT92fvsNy0/d377IAgJ+bs/3aXvsNy0/dpe+yIAT83Z/u0vfYtyz/d5e+yIiiW5afu8vfYblpn6u/fZEZME/N2i/7PL32G5afu8vfZAMgT3LT93l77F5u0/d5e+yIAScLT93l77FuWn7vL32IMAS3LT93l77Dzdn+7y99iwDQD3LT93l77H5u0/d5e+yA0A/N2n7vL32Dp2f7vL32IMFwS83afu799g4Wn7vL32ITIJblp+7y99h5u0f/Z5e+yA0UPzdp+7y99h5uz/d5e+xYDBA/N2n7vL32Hm7P93l77EJgS3LP93l77Gqdnj6tL32QwMok4Wf7vL32JQtP3eXvsQmQS3LT93l77FuWn7vL32IWChuNp+7y99j3LRr6vL32QaEkQZFTtOtvL32DpWf7Ca8JkQAbtrKX61an+Jjlpyl9BXhPufBkgQyClXtq1D6WnKK7en3mE3NO4qU+ClmP2ZcURqW9tc/N/QVX7rJ8fxWpQ2zNc21W2lirHGeTXJmAz4AYkNlAw6CwAAAhkCAAAMjEGQB8wGACAAQAX7WzioKtdZUH82HWX+Q7K2jCmri4WU/o4P9bv8AAlVqSqTcpvLNSf7TU61aVRKKSjTXKEeSMOBgVAMAAAAAGgAYCAAAYxIYCBDAAAAAAQDABMfgDRQhoMDQBgGgGBEAGAh+AgIGADKEAAAAMAABDAAYAAhgMBB0AQAAh5AGRJMQCQ2AAA0IMgDI4DqPJAhgAAACAYCbADNTrYg6VWKqUXzi+ngVLyy83Dz1u3Oh+MfEzGShVlRnmPFPg4vk0L9+jUDRe1G0jGHyi2X6FvjH7D/wNfxMWYqQCH0GhCGJgAAAAAIAAbEAAW9Pto1Zyq1foafGXe+wrQi5zjCCzKTwkbSvijThbU/mw+c+2RZCo1qsq1Ryfgl2IxgDNIEPAsjyAANCAAAEgAaYNAkAxMYYAEMMAACGAANIAAAACgXMABcyABMbAoAAAEhgh4AQDEAsjECYDGIAAHyGuQAIAGAg4jwACH0EMBCZJAwIgMOoCAYmAIXUEPAAIeAATEMABAAgBAwBkCxkB4EwDI0xYBAZqFVU5NSW9TlwlHtRRv7b5PV9F5pT4wfd2FnBljD5Tbyt5fO+dTb6PsFmwajI0JrDw1hrmgMKGAxPmAgAABDEhgITY2Jkov6XHc85cSX0a3Y+syTeXl8WZGvNWVvS6tecl4sxLkdJMmIYMEDASGgGA0DAMgIYiSAQ0IYBgBiAaDIhgNCYDABcgYygQNAkAAACXMgYDAoEAIAAZEYAAB1AGRJMWABMkRSwMBoBDQAAAAADABAAANAwABAAgGJjEwAb5CBAMMAgYERgACwDGLIAAhgITG0ACyDDAwFklCThJSjzTyiIYIIatTSrxrQWIVlveD6lI2laPndOqLrSe+vDqapPiZ69UxDEQAAAAAAAmOjDzlaEPtSSEyzpkd6/orvz+BBbvJb11PHJeivYYkOfGpN9rYHRAADAAAADkADAEPAIAGBEkACGAAAAgAENCYDAGxAMBAgJYEkMAAAAoADIkAwDIADEDABgRyHUgbGhMEUMA6gADEAANB0I9QGAAA+YgAAABMBgJhkgfQBZAoYnzACABgJgADbIgMGAAACyGSgQiWCJA0GBAnxAs2STquD5VIuLNK1utp81wNtby3bim/4ka69ju3lZdk2TrwY1yE+YIZlSAbABAGQAiy5o/wDOFPwfwKbLWkfzhDwl8CT0ZnzYxdRm0AxDKAAABgIbAaBiRICOB54AIBgMQBkeRYDIDBiWcjwAIBiwAxdQABoYkNAAAACYJ8QYkBJoXIYmANiHzL+iaRe61fxs9OourWlxb5RgvtSfRf6WQKVOnKpOMKcZTnJ4jGKy2+xLqdXa+TbbK5sndUNmtTnQxnKppP3W978D2zYPYDTdjqNO7v4/KtXlHOJLDj49YR7vnPq0uB6lomq3tzSq5qxUYNbsFFKKXZg5df0zxqc76+Gbm3rWtxUt7mjUo16b3Z06kHGUX2NPijEfbW3uw2h+ULTvNX9JWurwj+gvKcVvxfZ/FH+F+zD4nyVt3sXrGxWrOy1mhiMm/M3EE3SrpdYvt7YvivxNcf0nX/pecc0iSI4wGTbKTEGRFDAAAGAAwDACyHUgeBi6A+QEebAA6gA0AMADPAENAJiwSEAgAQEhAACwCGAARySEAhDwAEqX0kPWRT1P6/X9b8i7TX6SHrIpan/OFx635E68FdEiKJGVRYAwAYAAEWW9H/nCn4S+BUkWtI+vw8H8CT0ZnzAHzYG0C5kiKJFAAAAAA8AA0AAMXUAAYAhAMjgY0ADEADEA8AIGAwEPPAQAMAAAYhiABoz2VpcX13TtrOjUr16jxCnTjmT9h65sd5KqdCEL/a2pBU+cbWMsp+LXz/Bej2t8iWyDiNh9htT2suYO2hKjZZ9K4lHKeOe4uvjyXV9D6A2d0XSdkbKNpolONS6XGdy/S9Lq0386XfyX6qJuvGFBWtlT+T2qSjuRxxS5J46dywgpLlhtLnk59da1ItelKbblvTlxbk/xZ1Wy0YxtLlKXWPQ5SEnjEcvxOo2Tg3aXTXzVJeHU59eNRtnFxalldqw+KDWNP0zaTSqul7Q2tO6taqx6a4rseeaa6NcUPLi+XAnjK4dhhp8u+VfyO6nsjKrqOkKrqOh8Zb8VvVaC/jS+dH+Je1LmeTrtXFdx9/291Ki/NtKcHzhL/XA8q8o/kQ0zaTz2pbJyp6bqksznbNYo1X3pfNffHh2rqduP6/50xefx8qhk2m0egaps3qU7DW7KrZ3KziM1wmu2Mlwku9GrO0+2DTDIgAYADAOACGAIAE2AYAYgABgACaGDAj1AYMBBgEAAAAACBhgAESSEAdBEuBF8wJ0vpIeK+JS1P+cLj1vyLtL6SHiijqf1+v635E68GBciXQhEn0MKTAGBQITGJgRZb0j6/DwfwKjZb0jjf0/B/Ak9GfqwYPmwRtAkMAKBACGwBDEgABiGAADAAAZFgSAiMBiGRAmBEeQGxAAAAAgGBsdE0PVNcq+b0iwubxp8XShmMfGXzV7Weh6N5I6kKcbjabU6NpT5+YtWqk33Ob9FexSJsg8tpwnVqQp04ynUm8RhFNuT7ElxZ6Lsz5KtUvoRudcmtLtFxcJ4dZrvXKH9bj3HpGkUNE2boOGz2mQhWaxK5qelUl/WfpexYXcOrc3F0815ynjOIrkvBIze/wAXGfRLLRdnLd2+hWUHN4369Rbzk+1t8Ze3C7izOdS4rqdao6k3xbbKUKa3UpPCzlpFmlJZwnJ8O0x6q3Tkt5ZfTGO0zRmlj/SK1OnUqv8ARRbwstLgku1t8l4nPbTbc6Zs9SdKwnTvtUx85LNKl3rPN974diYV0+r6pY7P2CvNaq+bptb0KEXipUX5Lv8AuyeT1/LRr1PaelcabWVvp0PRVmlmm45/Wi+fi+PecJtDr99rl/OpeVZ3NzN54ybwautot1ToO4Um5+HDwM2amx9n7B7daRtpaqNpONvqWMztJS4t9XTfVd3NHWbslz5rmfA+i6tc6ddwqU6k6FxCSaabXFdV/rJ9H+TXy00r5UrHaxtVOEY30VmX9dL5y/iXHtRi8/jcr2twU1iXBDUXTkpRbTXVDozpVbenXt6tOvb1I70KtJ70ZLtTMil0b3jKqOv6RpG0+nSsdobCjd0JdZx4xfauqfesM8A2+/5P19ZKpe7G3P8AtC15/JK8kqse6M+UvCWH3s+jWs8uK7iMJTpy3qcmmuq4F56vPiWS+vgTUbC7028qWmoW1a1uqfzqVaDhJex/ErH3jtHoOgbU2fybaPS7e6gvmzccSg+1NcY+xo8X2v8A+TrvqdxsZqqqR5/JL15a7lUSz96fid+f7S+sXivnXIZN/tPsdtDsxVlHXNJurWCePPOG9SfhOOY/iaDmsrl2nXdZCGIAHkBdQAaAQASWQFkMgHMeRZEwG+YmwEwGAAADQkGQBoQwAWQBAAuIDEBKn9JD1l8Slqf84V/WLtN/pIeKKWpL+X1/WJ14RgiiRGJMyqLQDYARQDaEBFot6R9fh4P4FVlrR/r9PwfwJPRnBA+YG0AxDKAbEhgAwQAADAAEMGACwAwFgRntberdXNG3t4OpWrTjThFdZN4S+9no+kbD7N1LONTUtdvvPZafyahBQeOe65ZbXe0s9hLcHmQYPW47G7DxeJajrVTwdNf+ws0tl9hKLTlb6vcPsldOP92KHyhjxzGeQPEfnNLxeD3Cjpmw9us0tmHXa63FxUn+G8XKGoaRZv8A6M2Y0m3kuUvk8JP72myfJceF2dnc3s1Cytq9xN9KNKU/gmdNp3k52qvd1rSaltB/r3c40V9zefwPWntXqe5uUalOhF8N2nFJL7jX1dSvbl5rXVWWf4sInyMc7p/kkjSSnr2v21vHrTtYOcvelhfgzo7DZnY7R8O3016nWXKpeSdRZ7o8I/2WV4rEs8W+bLFLOOWO4zbaNzV1u6dBULeMLaguEadKKUY+CXBfcUt+dWW9UnKpJ9XxZjiklx4vnhGaLxnhh+AGSEIuOMcDMsJcMswUVKrPCzJvkkst+wr6lqenaXCctSvIwmuPmabUp+3pH2v2EGxpt/NS48sLi/YY9W1TTdDpOpqtyo1EuFvTadRvv6R9vHuPONd8oleUZ0tIgrWnjG/nM2u+XP7sHntzqVxe13iUq82/nN8F/ruJqu62s8o17qdKdtaYsdP/AGcHxl3yfV+PsSOFpRub6q/Nb0YSfGb5v/XaW7DRalecalw9588dF7DsdN0yNNRUYfga55t9S9NdoWz8IpNx482+87Gz0eFa3lGcVhY5oyWVCNNLt7MHT6TRVSlPdS6cVzR2kkc7deUbSbIupJujDGOxd5x1andaXU3K0ZSiuUlzR9G3FlGcXHCy+eMHNa3stSuYPehByeeLMdcb9xqdY5bye+VDV9lqqVrcKvZyf6S3qelCfiuj71h+J9J7D+UPQtrIU4Ua0bLUJf8AZq81iT/gnyfg8PuPknXNj7mzqSq2uV14I01vqNexq7tXeo1F1XJnHrj9dJ0/QKcdyTTWH16EGs47V1Pl/YLy0avpEaVvqslqVhHgoVpNyiv4Z8WvbleB7vsvt9s7tNCEbC/jQupf9mumoSb7Iy+bL2M5XmxvY6SUE228NmJ5hLMW4tdUZakZQbVROL7yKaabT+8gbvZzhKncU4V6bWGpx59xxW0Pkx2C2glKdxpUdPuZ861o3Ree/d4P2o62bXcjBOPdnJqfXg8R1z/k41JynU2a2gpVo81Su4cV/Wh/+J5/rXka240lyc9Gld01+vZ1Y1Pw4S/A+qGtx5zKLQ46jeUuFO5k12N5+Juf06jPxj4g1HStQ0ybhqOn3lpJc1XoTp/i0UE1L5sk/B5PvN6xWcHG5t6FaD55j8cM09/pGyWqZlqey2nVG+cvMQz9+Mm5/a/7E+L4laaDB9e3Pk18mt05SehTt883RnOGPDdn+RrK3kZ8nNdvzVfVbd/w15vH3pl/7RPhXyqgwfTdbyF7DNZp7QapT8Zwfxpmu1TyA6HPTbitou1VX5TTg5xjcwhKm8LrupNLvWcdhf8AryfGvnVAzNd0Klrd1ra4huVqM5U5xznEk8MwnRkAAAAAGADoAwAQsgwQAgYxAAmMQDp/SQ8UU9S+v1/W/Iu0/pIeKKWpr+X1/WJ14RgXIl0IxJdDEUgACgyAIAIst6P9fp+D+BUZb0j+cKfhL4EnozPmxifNgjogGLAwAEAASTGRGAwEAAAmIB5GRDIG82Mf+9ujf+bh8Trreo6VC3nHk6ccrt4HI7E8dr9GX/ioHVU0/k9Hs83F/gY7I2VOdOSTi14PmjNHPPga+j+jm3ll+FVTWYce4w0sQxweVldplio83nwwYqdGrPH6Of3NE6iVNenKnDt36kY/FgZYRjJ9eHcjM8R4KL8Sg76yoxzVv7WPdGbk/wAEync7T6PS4zu6tSS6Qp4X9p/kNMb6nx7PiWIxW8k+OeS6s4a42+tKSxbWjqPtqSb/AAWEaPUNv9VrxlCjVjbU30pJQ+HH8SaPWK04WkFO6q0beHP9NNRz4Lm/uNFqe2ejafBxpTqXlbsXoQ/xf4Hjlzq9e5k3UrVKsnzx1MMY3NbhCO4u3myaruNZ8oGo3VKdO3nC0oPnGmt3Pj1ftbONrX9a5lmO/Vk/1pcjNa6RKo06rc33m7tNOhBLgjU5tZtxpbTTa11JOu3JfZXI6Sw0qFJJKPHpwLtvbqEVwS48l0L9CD5Y4drOk5kZt07Wj5tJOP3G1t5KDSzjp4lWnCPTPB8y1RjTTxPp28TcRs7RKcuPL7sHSaPFQct3LzzaOboVMZSSxzxg3+k1vQkscW1yYRuoxjlPOcdETdtCtjOcPgsrJipNuazjhxzjJcpSpp8JtdyQVrb3SaVanKLjBZ4NNdDgNodiqNy54p4efnLmz1dwyuGJdcvGV9xhubWFSOeKb6EHzPq2y97plSTtnLdXToa631GtaTxVUqMu3mmfRep6PCtvb8E88OX3HD67shQruTVJcUuRi8fjU6/VbZHyv6/oVKFH5V8ss1yo1/0kUu7PFexo9d2c8suz2qxjDU6dbTrh8HKH6Wn93zl+J846rsbcWs3K1co9yNHWhfWb3a9LeS6rgzleP1udPurTb6z1al5zSr22vo4z+gqJyXjHmvuJ1MwfpJp965Hw9p20dezqRlRuatCpHlltNeD/AMz0PQ/LNtNYQjCteK9orlG4iqq/Hj+Jj4/jWvpaUnxTaa8TFJxSy1w7TyfSfLlp1dRWsaQ6cus7Wq4/2ZZX4nU2HlG2R1HHm9SrW0n0r0Mr74N/AfZrqJKEnx7coxzSWcPPiirbavo91ws9a0yt3efUH90sF1W9Sst6hGNVPjmlVjNP7mBXayuEo8OkmzE4J8MQ9hYq2lxTWalvWj4wZhq1adtbyq1E1FdM8W+wsRjqyo2tJ1K2FH7232HNXV5UvLvfjJqkoTUYcsLcY9Tu6t5Ug58IxfCK5JFa1i1Vkum5L+6yo+ctq5b202qP/wARL8jVm02r/wCs2p/08vyNSemeMGMiuBJAMBAAAAAIFyAAGIBgBEYmBKn9JD1l8SlqX84V/WLlJ/pIesinqX84V/WJ14sYIkmRiSMQIAAoQwSACMi3o/1+Hg/gU2XNIeNQh4P4EnozdR5E+YG0MBIYAADKAfIQwBDAQDItEhALAhsQG82If+9+jf8AmY/mdfR+r0f6OPwOP2I/636P/wCZj8GdjbcLajn9nH4GOiMuFucevEu2unu62f2iuKdadKtZWca1OUerdRRa7uDKnKKydBoUYvZLbT/6dT/9aJiq8PvdWvqVTcrV5Jr25+8qPVK0nxrTfgsFvWbf+Wwys53uHtMdOzjjkZyrqrO8qT4fpZeLIxnWfzYJeLNpG0inyLNO2XVF+FNaVW9xUfGTS/hRYoaXvPMsy8eJvKNGK5otU6cY4WOJqcJemtttOjH9U2FG2iunItRSS4YyZqcUnlo3JGbSp0lGPLBapU0sccEE849H2mWMsyXYaRYpxXBZ5meLUXnPHlgrwl6Ky+D6D3+mOIF2NTjnOX3FiNWLxjgapVkk+TN3sVp8dotft9M85Kn5x4copOX48OSbz0SG4J0asYpYax4G60q5jGLU8ZfBPJ6Ra+S3ZmnmNTVL6o/4aiXwibG28l+yqXoXWof/ANz/AMDn/wBuWvhXA291vJcknwzk2lpW3m+O8uHH4HZS8mmhpJUdQvoeM4v4xOa2o2fls3d0abuFcW1ZN05y4S701y9q5l5/pz1chebJqVGUM5fUzzcd1br7+Zqadw91L0cci3GpvRTUuKXTobYSrwTWcZXb3dxr7q2hPg0jYSqYWJN+BVqTeXxeeeOoVpbnTaU296PDmc9quz1vWz6Cfs6na1MNP0eGOLKlaO+uPNd3MDyXVdjqM5S3Iej3I5y72Pq0ZN03KPY1wPbqlvGSw8Zf+uBRuLOm047mccl3mbxKu14VX0vUbblPeXeslVzvKXGpRz3p4PZrnTKdSXJPj0XE093otOS+b3mb/P8AF+TzOGp14P8A48MfZbM9LaO7pSzTu60X3/8A6Oyr6FSxjcXLPI1V5oNOEXLHAzeKvyila7dbQRmoWuq3S8Kkkl9zPonZ67vb/YXQL3UbmdzdVVVjKpJ8WouLjl9Ws8z5it7eNPVJpLCUV8T6a2U/+WOzmG096v8AGBjMa9ZVD0ZJYzhPl3mShhVWscNyWG/VZCKS68OS+9EqDSqNLrCTb/qso+bdrH/vPqn/AJiXwRqkbTazhtNqn9PL4I1SPRPGDYcxi6AMAAADA+ggDAAACYcgyJgNCYxMB08+cj4opaj9fr+sXYfSR8UUdR+vV/WJ14sYUTRBciRgJgMChkWPIMCEuZb0j6/Dwl8Cqy3pH1+HhL4EnozdQDqwOiAAAgYANFCRIQ2AxAhgIABgJiBgButiv+tukf8AmF8GdhQe7b0P6OPwRx+xT/3u0n+nXwZ11H6vRz+zj8EY6Iz8cLHQ6fZqG9srtp/9Ppr/AO8jl1w5nVbLNPZTbNf+BpL/AO6jCvGtdp7t/SX8MvijHTjwLe0MXHUaOee7L4oxU8YRqeocYrhlcTNCKTXDoQS6mWOOBoZYmaP+slePIyKWFx8MBGdfgTjLHDODBv8ADljxI76TyXRsFUWOb9oQqY454l7ZLZ2/2nv4W9ninTbadaa4d6XbjrxwurOz2x8kuraBosdSsbqlq1vFfpY28MTh2tJNqS8HnuZL1JcplcEqixz4ZCddbuEa6FZbuU85XMjUq+i8s1qJXl66abznB6D/AMndO82lr3k/nU6NeSfco7v5nkWpV2k+PA9r/wCThbOlYX90lztoxz3zqZ+COXdb5j3ClLM8y4eK/E2dtJYSTz7TUUaifHml3GwtpLHccK6NrQfVnn/lwzGx0e5hw3au4/B5X5ndRlvPp7Ucl5aKWdgJ18ZnQqbya7mn+Q4udSnX3HnljdJQj6XB9TZ0blKK3W23jhu9TjdKupTgm28febWneKCT4Y6pntcHQfKHvZzhd3Fe0hKtGcY45Y4HP1dVpv5zaSydTsbsvf7QxnWhN2lrH/i1YN7z7llfEzbOZtJLfFRTi4tttNcc5Mc5ZfF72FhtPDL+0uzuobO1FK6cKtnN4jc0k1FPskucX+DOfd0pNZcuHBYEss2FmerFWKzvYy+a+4wVY73Hk0uTZJVFur2/OXQU6keKfsKKVenFxfb2vma+rFcWnjj14mxrN8Hw59SncPMnybXVAaqsk3nC456YRqtUjv0pfcburx4KPXkzU6hjzbS9hKPPnBLWKvqr4n0hsn/8sdnUkuM6/wD7D5zlH/pmt6i+J9F7McPJjs5htenX9nCBw6dYyyk1F458MfeQtn+nljluT4f1WQcsyaa7hWst2pnnmE3/AGGB867Wf9ZtT/p38EatGz2rf+82p/0z+CNYd54wYAhsoQ0LI2AmwEDAaASGAmRJsi0AAAZAdP6SHiilqP16v635F6H0kPFFDUX/AC+v635E68WMSXAYkSMQIAAoAbEgYEWW9I+vw8JfAqFvSPr8PCXwJPRn6sAfNgjaDqMAAMDFkZQsjDAIBgDBAMixsiwBiYEWQbvYl/73aT/Tr+6zsaH1ajw5U4/3TjNi3jazSn/36/us7Cm80KPNfo4/BGeiM+8+46nZN52W2yx0sqP/AKpycW1zOr2RWNmNs2n/ANio/wDqmFeUbSLGo0PUl8UV44USztLx1Khnh6MviirB4RpGSD4GVLqYlxJptYNDIvEmpe0xxfsZCc8RCJ1Km68m/wBjtm7naC5U5KUbNN5k3jfxzw+kV1l7Fx5a3ZfTI61q9K2qN7jazFPDm28KOemer6JM9pto0bK0jZWkYxopJSlFbvnMcsLpFdF7eZm1ZFmw8xp1mrTToKNFRUZTUcOol0S6R7uvN9232d1q40q5k44qW01irQk/Rn/g+80MXwXBdnMyRm3HMOvXsMX7bh+UrycWWvWNXaDYxRjc8ZXFm8RzLrlfqy7+T69p4NTsb65vp2VK0uJ3kJOEqCg9+L6prp7T6H0bVLnTLyNxaTan82UXxUl9mS6o3F3rFrWundWulWtveSSU6md9cOTSx/iJ1Z9JZrxnQPInres0lW1S4o6dbvm28v3n6OfDJ6rsds7bbG6fV061uVeObjv1Emo4jnCWefPmWKt7Wu6qqXNWdSfLMny8Owz0peccuLeCW2q29vUeV81I2ltPPD0fYaKg92MYxjnhySybOz9HjlpmK1G5pT68crkLU9PtNf0mvpWpucberx3ovHTDX4mKEs8G/wACzS4JPiZV5nq/kk1Oypueh3lLUKK5U6uKdT716L/A871Wpd6VcStNQt61vcJ481VptN+Hb7Mn0vC5nT+ZLEumBXTtNSpqGp2VK4UXlSksYOnP9up6xeJfHkHk32Bq6vUhqmuKdKzi8wpvnJ/m/wAF3vl7TDzVGjG3tqapUILEYR4f6ZXlXXoRglCEViEILCiumAVR458THfV6u1rmSLM5ULi1qW17TjVtqkXGcJrKw+1Hjm3WxtXZ2s7yzcq2kVHwk3l0m/1ZPs7H7H0b9Wk23lE/O061vUtbunGtbVU4zhJZWGuPAcdXi/R1J0+f4XG+sdchPi5cceL5G0232fjszrnmaFZVLSvHzlFSeXFZ4xb9qw+znyNDKtmLivA9css2OFmMk54zlrxzwK1STjlNrL45FUrNcHHHVrPBGGrJNp5XHtRRhryzJ8VhdV1NVqM8Unjm+hfqze5hLDSNTfyxSznmQcU23rVX1F8T6K2d9HyZ7OJftK/wgfO8fS1mr6i+J9D6Bw8meza6+cr/AAgcOnWIuSclng3yMNGbU5LruS/usG3nt48yFJr0+6EuP9VgfPu1H/WTUv6Z/BGtNjtP/wBYtS/p38Ea1HeMGhggZQDFkYCDAxAMAAAIjYgGIYmA6f0kPWRR1H69X9YvU/pIesilqf8AOFf1jPXixhiMSGZgAACgQCGBGRb0j6/D1ZfAqSLWk/XoeD+BJ6M/VjF1DobQwBDQCQ8AgKAYgAYAyIDEwE2QJsTYCYG42M/62aT/AE6+DOwov9DS4L5kcfcjjNjpbu1mkN/vMfzOxoN/J6XqR+BikZ8rdR1eyLX/ADZ20T/caP8A6qOQjLLxxOr2Qaeg7YxfJ6fTePCqjKvLNo5b2o0fVl8UVoPgixtI0r+3x9mS/FFWn0ybnqM64ciUXlcTGmSzh8ihyeDBWqbq8DNLllmvu5PdeCWizs5rlXSdcp3NCSVWEozhlZTafJ+J71a3trqlhQvrJ4o1ucc8acl86D8Onamj5grtqWU8NPOT0Lya7VKzu/NXcv5HWajXjz3H0qJd3XtTZx1t7G5N4XdnJlhxjiTwu4qSzSlu7ykualF5TXNNdqawZIVcruXMourj6PJJ5Znp5z6P3ZKVJtPd7FnJZhPHTHb3gXYSbS4cPAv2tTHDd5+w1VKom8J5xx4cS9aR87lQi3JLLwiDbUJ5eXxfaba1nmJx91tFo2mJxv8AV7KjUXOKqb8l7I5wRtPKNslS4VNXll9Va1MfAlaj0G3binxz4FmM1urdeGctpe2GzuptQstbsalR8oTm6cn7JpHT0aTjTi3DEZcU+j70+piqyN72eKY+RjbS44xx7SO9lPDAyRm10bJ7+cvK4FZziub488mOdXEcp9MZAtedwnx49vaVLvULWwsri+vp7lrbw35vq+xLtb5IjTcq1SME+L6Hz/5bfKFC6uVo+lVd+zoScVJcq1Tk5+C5L/MsiW4xavtbcbU7V3t3Ve5ShiNOmnwguHBPuSXEyweMNLOHnj1OK2WUqdHnmTe82+bOvo1W4RbTXZ4Hq5mTHHr7qzJvceHl9hXqywpLGF2Lp1E6jWFjj2PqQqSTbaWeHQqK9fHHHsyau/lmDTxyL85rLSeVjtNXqEuuOYo5Wjj/AGxW/o18T6F0KW75N9nE/wBpXf8AcPnqgs6vWa+xH4s9/wBIbXk72ZXbK4f4wOFdIxb3pc2ub5mJT9KrwXzJ/wBxirNrkujMWcKq8/8ADm17jCvCNpX/ALxaj/TyNci9tDx1/UX/AOIn8SijvPGEkAJgUAxAwDIxJDABAIAFkYAMTGhMB0/pIeKKWpfX6/rfkXaf0kPFFLUvr9f1jPXixhQxIkZEeIDAoSGCEAmWtJ+vQ8H8CqyzpH1+Hg/gSeiwNCBG0MAAAGIaKAYgAYmAMBAAmAmQkyTIMg2WyssbUaS//FU/7yO2o4jRpLruJHB6BU81r+mT+zdUX/bR3kk4txxybX3SZiicsLiub5HU7FYnpG1sH10xN+yrE5OU8pJdDrPJ699bR0V/xNKq8H3SizKvLdp1/LLd46TXwKdN8Mmw2qjiravvkvvSNdT5czX+ozxeOIdVkj94KWFwZRKUkl2FG4w8lipLCKtaRKNVcw4mbZ+1rXOrUqVu3FvjJrsC445O08lGnOd7O+nDMIZnh9VHkvbLByz7bepWNrLT9MsbStUlOrQoxhNvo+Lx7MpewtU5cOGGyopuUt6cnKUnlt/iZ4NOXLuNC7Cpu4i3wM9OcZPDeepUg8yxLs6lLabW6WzmkfK57srmqmram+PLhvtdifBdr7kQWto9oLDZy13r2alcyW9C2i8SeeTk+i/Fnj21vlD1TVk6Urj5Par5tCl6MceC5+LycpresXWo3tWrXqyqV5yblOTzhv8AM10KDm8vLb5tmdVYq6pVqfbl4ywYfldV/qx/EzwtOHIyfJHjkMqbELfVK1Hlvx8JZX3Hd7E+VLXdnZKNleylbZ9O2qenTku+D+KwcHUtWlyK06LTysprsJliyvtXyeeUPSts6So0sWmrbufkrnlVO105Pn6r4+J1tSeHJcmfB+iavX0+7p1KdSVOtCSlGcXuvK5cej7z6x8mO3sNs9FlC6kv9s2sM1ccPPw5ecx9pcpLwYxZXbyqPipNewxzrcFu8Mc+JVqVHlZ4Z7+RCU+GOQVao0HfRq2dSrKjG5pTob8Xxi5RaTPkrbHZ2voe2V3Z3u83Bp03LrH/ABymn4H1S6zzJrKfRnnvl50RXlpp20UEnP5tVrt4Rl+O6/azXPrPXjyzS47kI8OHY0b6jVa5Yx3nP200orBehc8Op6HJtvO7yXLPZkxVKi5cPuK0auY9Bymn/iwhVZ8XxfHmau/lz7e8u1Z54Z7zV31ThJ/hglI0Vlx1K5eOUYr8We+WknS2E2Wi+GYV3/aijwXSm5390/VX4M96vZea2Y2Xo9FaVJffVa/I410ihOW8lxzjOfwMNSeKdbjw83P+6yTmuHTBVqNOnXeMfonw7+QV4jrMt7Wb99txU/vMqGW+lv391JfrVpv+0zEjvGDJERlDEAMAGhJDwAmA2IAxkAQwIiJMiwJUvpIesilqX1+v635F6l9JDxRR1L6/X9YnXixiQyMSRiBAHUChAxgBBlvSP5wp+D+BVkWtI+vw8JfAk9Gd82GBMZtDAWQyAwFkZQIEAcgGDDImAAAMghIxsnMxyJRK2qeau6FT7FSMvukmemXy3Lu5j9mtVX9tnllR4hLHPDwen3lTz1xVq54VJKou/ehGX5mVQb+/mdX5MZb20d1Q6V9PuaeO30M/kclngn1Om8m1RQ260pZ+lnKj70JRMjz/AGsi1GhJ81Ux+D/wNRB8FxOi23oOl5+LT3qVbDXZ6TRzVJ+jxL/qLCeVnJGUseBHe7DBUqYLo6vZDZK82pquNtWo29NZSnV47zXPC7F1baR19HyR2kI/9JbR2tOXVRnBf/kavYb0NAqVE3xhSXscptr8EbmM1Ka5Z58DNq4P/hhslbL+V69Os+ynGpP4KKLen6fpui2btNJlUq0ZNN1KkN1tLkkuPDjkxxm5YzlolKUnJL/TIqzCWeGcMswksLPHxKkM8coy03nm+7gFX7WKr1405S3YPjKX2YpZb9iyzxPyjbQVNX1utUg3GjF+aoQ+zFcF9y/Fs9g1G4+Q7Nazdt+nGgqUO5zfH+yn95893KdW+nnju+j7ev4maMNvb72OrNnQtlw4DtqWMGwpw4LBucs2scKEccizTt4tcVjxJ045SRboxwnlfcaxGvrWqa4I1d3ZtZwjqo0oyWUuBSvLdNfN7iXk1xNxSwdV5NtpLjZ7aC0v6Ev0lGosxfKa5NPuaymau+tsN8DVUpujdRaeM8DlZlbj7hd1QuadG5tpJ29xTjWpS67kkmvu5PwMLm23+Bxnkpv6mo7BWUnLenbVJ0Fn7LxNL+1I6iU92SypNZ5DMXWaVaUs45P8C5T/ANl6jp09L1+g69jUe96smsPKXR93YaiTk0s8OPUIcueeHgLBCv5J9i7h/wAl1W6tc8s1Xj+2mUa3kVtHL+QbTQkuiqQhL4NG187Jxw88CO+3HdeH3svy6/TI4Lbbyd6psla07yvWt7yxm1Hz1FNODfLejx4PllNnEyqeisviz1/yhXVWl5PLin5xul8oaUenGG9j71k8VVVTy0dOLbPtjqSeM06mE+vtNXfSbg+SLcp5znOEa7UJ/o3x4eJusxT0Bb9e5n0dTH4HvG0bdOjodv0pabSz3b0pv8zw/ZSn5yUF+0rv4pHtu2s/N7QzorlQt6FHGeWKUX+bONbjTzk0st44dSvXq7trcPooJZ/rIlOW/DD4eJr9brfJ9GvaksfNXswpP8grxly3pSl9pt/fxJIx0+SXcZOh3YSQCRIoAEMAAAATBcgAAYZEAAIYgJUvpIesilqX1+v6xdp/SQ9ZFLUfr9f1jPXixgXIkhIl0MwRYDYFAIYgEy1o/wDOFPwl8Cqy3o/84Q8JfAk9GVoaB8wNoAAAGAAAh5DAFAACyQAmwFyAiyEuRNmORKrG+J6JaVPPaZYVVzna0W33qLg/xgedSO52bm6ugWbTX6N1qL9klNfhNmBfi+nYbLZy5dhtFpd2njzN1Sm33byNdwfIHJwW9HnHivFcUQbDyr2qo6vrlFLG5XqSXvbyPO6fLgeteVemrnWFdR+Zf2dGun270MP8TyGg/QWea4Mozb2Cpcy544FmRQuHxJSPT9hJtbPSWMrcof3Zm8jHr9xo9gcPZ2T/AIKH/vRuMtywuJFWYtruS5cTJF+BVhNt8M95JyecdwF5Tbljm+xmalLEpJv2GvpSwk89S1GplcG+wBbWxlPYO+3U+N3Si8erI8MpxzVqN83N/E+h6tt/tDY3XbaCzOlTpXS8Itxl/eR4DXp+avriHJKo8eD4/mIVYopbqRdoLl2dxTo9GXKbS49h0jKzHhLOSxTzJYKkZppcWWaEtzmyotJtLdfPvMVVZjzJKWe/oRqPdXDHYBpNRhwZzd1DFaLX2kdTqC4Z7e05y4jvXMF2yRy6b5fQvkMqOnsZeRk1hXFPGfVn/gjtqlSTlz4dmTj/ACZWjtNhKD4qVzXcvZGKXxkzp1NyxybWcGVWHUljLfPHUcKjbajwzxKUq2JTfF4fRE4VZRlh8XJcn+IF+Led1/64BKaUfR5LmVpVmuC7OhhnJt832tZ5hVDyg1N/YG8jLj/KOD//AIpni1GTS55R695Qq6p7BVlLjvXLSeeeKX+Z43TeVwOnDHSzOfDP+mavUJNQk2Xm2manVZ4oSS4trBqo6LycWjutW0eglxqVov73k9N2ouFcbS6rVb9F3NRLwT3V+ETmPI1aJ7WWVV/Ms6cq8n3Qjn8i/Ou6j35535em89r45/E51qMlRpcMrC6ew5/bOu4bM3Oec96K/Bf+43M3J5z1zwOV8o1VQ0i2op8ZSj8W/wD2oT1a87XMmRRJHZg0PALkMoQwEAxDFkAAWRpgIMjYmAgH0EBKn9JDxRS1H6/X9Yu0/pI+KKOo/Xq/rGevFjEuQxR5EkZgQAwKEhsAYEJcy5o7/wCkIeEvgU2W9I+vw8JfAk9GZ8w5g+YI2g6AgGkAIYsDAQYDIyhAGAIEJjZFgJmOXImzHIzVY5HWbFVt6wvKDf0denVXhKMoP8dw5ORudj6rjqtSh+8UJwXrLE4/jD8TI65vL7O0E+PHoRlJPLXJ8V7Q7MvgQddtHD5bsLs5qGU5UI1bGfjCWY59jPIrmHmryvDklNteD4/mev7PY1LYTaDT+dSznS1Cmu75k/yPK9oaXm9QjNLhOOPav8mi/wCCg3lFS4RafIq1/SJRudnNpqmm0lRTi1GO46c092cc5XLimsnRUdsKMmpVLSC9Ss18UebVaeeZhacfmtrwZz2xrHr1Pa3TJL0qVzTfVpxkvyNvY39tqNDz9lV85ST3ZZWJQeOTR4O6lT7TPQPJlfJ1ZW0nxrxdPi/11xj+aLOtpY9BUjPSliPBFSLXHm1gzwniLffwNI6LZW9p22sUoXbStLmMravnkoTWM+xtP2HlHlI2cr7PbSV6FSLxGbpyfevmv2x+B3UJP2Pjx7DrNU0mht5so08z1qxpKnVS+fWor5lRdso8E/8AMeGa+eKT4JFhS6ENTsrnSr6paXkd2rHimuU10ku7/wDRihI6MrtN8e4tQe8uGTXqeIlijJpceYF2GY8+ApTzFrPcYnPhnOGYqtR4afPxAq3slh9pS0PTqmqa3So04ylmW7hLt/y+JnqKdxUVKnxnL7l3s9j8muyq2fsI6vfwcbqa/ksJLjn9o13P8cdjOdajrvk8dNtrbT6OGrWkqbxy3s5m/ebXsMG9uyaT4LqYpyafHLfQhGW6kksLv6GVZpTcc8efHwMd9qNrpthO91Cv5m2g1Fy3d5yk+UYrqzHVqqMcLpyPPfLTqzt9LttMi/T3fOSx0nP/AAil94V09byjaFT5UtQr55PEKa/Fs19x5VrGhn5PpCn2Ovdt/hFHgSdaXBzl95OFCc3xcn4vJnR6xtJt3V2noU7SNOlQoxy3So53VlrLbfFt4S8DTUk0k0aPRbdUY8F4m8T9HhxO3MyMUqss47O41N0vOXdCljhKabXcuJsK0scOzsKlhHzupyl0pwx7X/kmKR6x5N6XyTZ7aTUW92St1aQffUkov8Gypv5zjm/gbWglpnk70y3SxU1G5ndT9Smt2P4yf3Gli+vLLwjDUZXJxfRtHDeUi4U9SoW8Xwgm37MR/Jnb0mnWg5fNTy/ZxPLtqrl3WvXMm87rUPbzf4tmufUrVoYkM6spRGRTGUMTGJgGQZHqSyAkgYxAPIgGAhMkRYEqfz4+KKOo/Xq/rF6n9JHxRS1H6/X9Yz14sYVyJIjEl0MwIAAoBDEwIyLWkfX4eD+BVZb0j6/Dwl8CT0ZXzGDDBtAMWBgMGJDAQwAAExiYCFIbIt5IIshImyEiVWKRksLmVlf211HnRqRqexPj+GSEuRjZiq9HqwjCc4xeYRk4p93Nfg0KL6Y6lTR63yrSbWrnMvN+bn61P0f7rgyy3jkVHW+TW6p2+1VC2uHi3v6c7GrnlipHCz/WwcVtvp1SzlWpVY4q2lVxl7Hh/kXaNadGrTqU3ipGSnBro08o67ym2tK/r22sUY5ttYtY15Y6VMbtReOUSDxtPKwQqQMihKlOVOfzoNxfsH84ChUgYJU8mylT7jDOHAzYutZOGC9oF5Kzvo7stxtpxl9mS5Mw1Vk6PYfZ56ld/KbiLVtBOWWui6/kjOfavR7e6hcUaVzTi1CtFVMdjfNffkzQqdOnUw5hFQhSpqnSglCEfspL/X3k48W21k2i3RlvNtYzzNppeoV9NvaN1aVJUbik8wnHp3NdV0a7DSrdXDhx48+RYpvhxSz2oK7nWdntE8ptm5UI07PW4pynbRai5S6zot9vWL/zPEdpdh9b2euKsa9rUr0Kb41aUHmK/ih86P4rvO+p15UZRlCbjJPMWpYafbnozs7LbqvUoU7bX7OjqtKPCNSb3K8V3TXMkthZK+Z41E/mtPwLFOqop5R9GXekeTzXG6l3Tq2leXN3NqqmH68MN+LZqK3k12IrzcqGuWMYro1XX4ORr5xPi8MlWSjl8F3l/TtH1DVpRjaUJ4k+Emn6Xgub/wBcT2+02T2F0rH8oqXdRdLW2xn+vPkXIa1b6bvQ2e0+lYJ8HXk/OV5f1nwXsHy/E+LmdlNgLTZ6NO92gW9eYU6do36Un0c/sr/Sy+K397fVLuvKpVw5PEYpLEYpckl0S7CjWuJ1ak6k6jlObzJybbb8TC6mXl4x2GWllvf69MGOTS5vL7UY1PezlcV+Bjcm+OfuYFy3lRUpVa/GlShKrUS5tRWWl48vaeA7aanV1zXq1aq8+k5PHLefT2LCPe9Pufkd7CruRqOD9KnPjGcWuMX3NPBxfld2JoWHmtoNEg3plym5pLjTeeOe+L4PuwyDyWjbLHFF23tU2lgyU6eccOJsKFFY4m5yzp21JRRaTws8hQxHp3IjVyo5ybRVu58GWtlrWVzOCim6lxVwu/ojV3spTapx+dNqK9p6d5LNPpQ1OV/XgnaaXRlczyuDcV6K9rx95i1Y3u2lSFLVKWnQf6LTbeFosfaS3p/2pP7jnpP0uHHHAnc16lxWqVqz3q1STnN97eX+JgcsNrK4GWkrivGjZ3FaTxGMcZ+/P4JnkU6rrVZ1Z/OnJzfteTv9trr5PoUaeXv1+Hsf+Sf3nnsTfKVkQxLkM6Rk8EiKZIoTEMOoERoMDSATESIgMMhxEAxMYmA4fSQ8UU9R+v1/WLlJfpIeKKeo/X6/rGevFjChiQzMAAAUAmMQCZb0f+cIerL4FNlzR/5wh4S+BJ6Mg0JgjaJIAABoAEwHkSAYAJjACLItE2RYEGQZkZB8jNVjlyMTMsjHIzVdDsjd7sbm1k+CxcR9nozXutP+qdBPhJ93A4TTbr5Df0LnGY05ZkvtRfCS9qbO6eEnGMlLde6pdq5p+1NMglnD4+w7vZ2S1zYPUdMfpXWlVPltuurpS4VIrwfH2nBZ6s3mxetf7B2ksr6a3rZS83cQ+1Snwkvu4+wDitpbbzGoRqxX6OsuL/iX+XwNdFZPTvKVs38hv72yp4nFNVraa5Si+MGvHkeZU3mP+JUNpYK1RcS1LjyMFR4z0IDS9Nnqd/ChBZiuM2uzs9p6lRjCxs4WdvDdjDG+1wy108F8TzTZ3UlY6rCeMvejJRzjew+MfHD4eB6V52jXowuLae/QqfNlj70+xrqjKpOXVccmSnPEO0xJriuo6c05Y48X+JRYy37V0M0JLrwfgV6T9NKPF9DNOD3ZOKT3ee602vHsCsqeJZXLkZ6MlzzJdcMoRlw4YeerRmhNpdja5Z5kFzzj4JPuXQsUajw8yec44soU+PpZRYpzaXB/AC25pNcc9RuTxl54dxX3nutZYk8PGcvBBY3uGc8u0lDL5y4Lp2lZNR4vn2mVb0YxnwhGTxFykoqT7s8yjJvYysePHiTb7OXZkryUlVcZpxa6MkpPio8X1YGaDfGWeGeBu9Evrecaumaq1LTLr0ajayqUsYU0vwfavA0Db7Pb0JQinCpOrUjSo0471SpLlFfm+4ivPtuNlauym0FW0qLNtPM6Ek8prsz3cOPVNd5qYLCysG12x2hlrmpRpxcvMW2I01J5aW6orPfhZ9pqYvgdOfGKl85eBhrS3UZpyWMrCya+9qpQbLUPT6PyrUHP9Wl1/if+R63Rg9F2CoW8o7t1q1Xz0+1UIPh98se6zjdgtAqahqNlZRXGtPeqvsXVvwXwOq2q1Snqmt1aluv5HRSt7ZdlKHBP28Ze0xWo1b9OTx7MhCLnUjDrJ82Ra3XnkY7i4hbWde4qeioxxns7fwyRXE7d3qudXVGD/R0lwXjy/BL7znokq9eV1cVa9T51STm+7PQSR1kZqSGJDNxDQxIaAADAMBkWMMAIQ2IBgAAIAEwJ0/pIeKKepfX66/i/IuUvpIeKKeo/X6/rfkZ68WMCJEYjwZgGAMCgEMQCkWtI/nCHg/gVGW9I+vw8JfAnPsGZ8wSE+YzaGgBAwBDIkgAAAAAAACEiZFgQfIhIyMgyDFIxyRlkQkYqsTOv2buVc6fCEn+kpYoy8OLpv7t6PsRyMi5ol2rS/j5yW7RqrzdR9ib4S9jw/vMq7bK6vhyZHeWePJkp5azJYlxUl2S6ox5QHpdnUW1OwNOTe9qehJUqn2qls/my/qvgeQ7R2fyPUpTgv0VbMl3S6r8/vOw2J2gls1tDb30o+ctnmlc0ulSjLhJfn7DbeUnZinbVqtG3mqlnXiriyrripQfGL9mcMs/Ev68o5rgV7h8DK1KEpQmnGcXuyi+jMNXOANXXWX3nT7J7Rzta3ma685GphTg3jzneuya/E56rArSgc79NPa6fmqltCvbTVShN+jNfB9j7iVGMp8ILPA800HaatYTcas1h8Jb6bhUX8WOT/iNrre2HnbHzFsqdKMvnRpScnLxfZ3F0xtdpdpqNhRlQ0+alVaanWXwj/icDY63Xtbx1qFSdOWc78Xh/68SjcVKlxNzqPj2GPcwjNtV6VpO3EJQUL6jCs3w85Se5P2rkzq7G8t7+2dzZ1fOU3LdkmsSg+xo8HacXmLafceqeTGo5aXdxTw92E3nq95r8y80ddGWMLiWKUms5zjxKbfhnxJwk8LjhdppF3ew0k+4x3N3b2VtO5u6nm6EGk5JZcm+SS6vgzHHKznDXNd5pvKBVVHZDDSbnUnNeyMUviQUtV8oVvbRlHT7eCfSrcNTl7Irgvbk891naO51G6VavUnWln51R54d3Z7DTqi5PLy33knSwjO1XrGxG2lKdvTs9XqOVGK3adfnKl3Ptj+KO4qJrluyi45jKLynF9U+p84UJ1Leop0201xx2nebKbbS062lb1FSq274+YrScdx9sWuXeuRZR6lGP6OpVrSjSoU1vVKk+UV/j2Lmzzfbna+dzL5BpzlCjF5Uerf25/wAXYuS+NHazbe41WELaz3aVGK4Rp53Ivt4/Ol3s5mzt25Zm8t8W3zL6jZ6XTcIZlluXFtvi2biPBJccFO1pqMV0LLm8YOs8YQrz3VwZhsaTvL+Kf0dL0n2N9F+Zju6jSUYrek3hJdWdpsFs5PUL2haRxut+cr1XwUYrjKTfZhfciVY6zRaX/N7Y641Cfo3+p5tbbPONP/iT+54/rHNb3pYikljj4dxttq9WhquqZtU42FvBW9rBrGKa6+MnmT8UafLjxxx+BhUk96SffxOc2/vvM2tGwg/Tnxn8X+S+86OnLzUJVquMQW9h9vRff+Z5hq969R1KtcOTlFvEW+xdfbxftLIVWgiaIx4E0dYykMQ0aDXIBZABg+QAAIBDATAYgAEMXEBCZJkWBOl9JD1kUtS+v1/WLtP6SHrIpakv5fX9Yz14RhjyJIiuRJGYpMAAoEJjQARZa0f6/Dwl8CrIs6P/ADhDwl8CT0Z+oYAZtAkGAGAhiGgABiKAAAgCLJEWBFkWSZAggzHIysxyM1WOSMclkysxyRiq6/QL1Xlio1HmrTxTqZ/sS9q9F96XabB8GcRpl58hu1UknKlJblWK6xfP2rg13o7hNVKe9GSk+HpLlLqpLua4kUnLjh8j0rYW9p7T7P1NlruSWoWqlW0ycv1o850fi0eZ9z4GSzua9neUbq1qSpXFGaqU6kXxjJPgyohtppEratK8pwlHde5Xi1xWOGX4cmcq+KPoHXqVvtfs6tpbCnBVuFLVLaK4U6uPnpfZkeHa7pk9LvN3dfyao26cn07YvvXwL79p59NTUgV5Uy7zIyhnkSxWulSHGgXXTGoGcNVPNkZUi86eCEo8C4a1s4YO/wDJjcbqrUl+tRqR+5pnD1oG82L1WOl329KMZNSzuSljfi1iST6Mz5WnqcU5NcOJmhiK4rJpP+dGkvpewXfSi/hIy09o9Ha417vw+T//AOjWo28W+PxOd8pjxoenUJP0pwcmvWqP8ol17T6PFrdd9J/0UYr8ZHK7Ya3HXLylCnBRp0UoxSlvbsUsJN9XxbZPRzFO3WBytsrkbClR4GdUk+aNfFNaCpbPoY6drmXFG/lQT6EY26zyJ8TWvoWiyuBsraik10Rmp0EuLM0V3GpE1OKxjGOBiqywiU2kuwhb0JX1fzUcqnHjNrp3eLNVFnRLGV1cK4lFtZ3aaxzfLP5HrF7GnsvsutNg1/tbU4KpdNc6VDpDxlj3V3lXYjTLbStMq7Q6pSUrW1fm7S3bx8orY4RXcubfRJ9xob69r399Xu7yo6txWm5zl0bfRdi5JLsRi1qRCD5ZXewz6S4dfvISnjgvaxXFzGztqlzVlFKC9Hsz2+C5kGh241J21rGxpyxVqZ38fj+HD2s4iCMuoXc7+9qXE2/Sfop9F0McTfMROJNEYkkbRIAQGgxDXIAEMQ0AmAwAQBkAABAAAAASp/SQ8UUtR+v1/WLtL6SHiilqX84V/WM9eLGFEiMSXQzAmAAUAAAEZFvR/wCcIerL4FRlrSPr8PCXwJPVZuYB1Bm2RkYkMAGIaQADAAAOoAAEWSEwIkWSZFkGN95GRNoi0SqxMhIytGOSMVWKSOh2Zv24/JJvMoJumvtR5uPiua9qOfkghOVKpGdOTjOLUoyXNNcmZV3snx4YafLvHJLhgraXe09QtFUwozzuziv1Jv8A9sua7HlGdxafHiu0I6DYbaWvsvrUbqMHWs6sfNXVs+Vak+ax2rmjrtvtlrG5soXmmy+UaLfx85b1o86f8L7JJnmLb8TtvJ3tZS0iVXSdcUqugXr/AEiXF28+lWP5r2jcPXlN/ZV9OvJ21yvTXGMlynHtX+uBhjxPa/KLsSmo09+M6U152zvKazGUWuDTXNNc0eNXVtXsbmdtd0/N14c10a6NPqn2mkYtwEkmOLyTaQEHHJCUTJy4CfHmBSrRyVJ0zZ1IFeVLLZmxpQxNcpSXtY26r/4k/eZeVHJOnb55Iz8TVGnSlN8XJ+LN5p9BU6a4fgRo22Gng2VGG6uBrnlLU4JLPAyKGfEIrvMkcL7uh0xlGNPtxyJSjFPgn7SfB4ISeOuAE20sdORGTwmJv0TBJzqzjSpJynLgkNBidzWjRorMpdei72ejbA7LQvJyVaoqGn20XWu7mfKEVzb7+72Ip7C7J1tQuo29HDm/TrVpcIwiubb6JLJv9qdZt1bU9E0F40mhJSqVeTu6i/Xf8K/VXtMWtSKW1Wtf7VvacbanKhplrHzdpb/Zj9p4/WljL9i6GnxjmsvHLA1hpZ5viQyly4r4kVOlmU1Hgnxbb5JdX4HF7Zat8qr/ACOg/wBDD53f3P4v2I3u1Gqx0yylQpYdzV4S7u7wXN9+EefLMpOUm228tvqyxEooyJEYoyo6RDQwGjSBAPAFAAAAAD4sAGgBAAmIbEAAAAAALIE6f0kPFFHUfr9f1i7T+kj4opaj9fr+t+RnrxYwrkSIrkSMwIAYFDyIBNgJlvSX/LoeEvgVGWtJ+vw8JfAk9Vm6jwIMm2TGIEAxiABgDAAAEDAQAIAZFjZFgRZFkyLRKrHJEGZWY2jFGOSISRkZCRlWbT7ydjcqpBb0Gt2pDPCceq/wfRnbW9aFzRhOlPfUo70ZfaXXPeuTRwDL+jak7GruVHL5PJ5eOLhL7S7+1dV7CK7DGHxXsDPYShONxBSi4uWE3uvKafJruYsYeH1CPQvJ5tjb21r/AM39pnKei1HmjW5ys59q/g7V08Cx5RdhlVhCFVx4rftL2l6UZJ8enNPqvajzXLT4M9B8n+3NPTrb/Ye0kJ3OhTfoSXGpaS+1Du7iy4Zrx7ULO4027na3lN060eOOakuji+q7zDFtn0Bt3sNQvbOjNVIXVhWW/Z39Djz7O/ti+D+HhuuaReaHefJ76C3ZZ83Vj8yol2d/anxX4lRUeAawQzlZDezwwA2sgopgufAngDHuce4sUoJIikuplprL4AZqcVzLEeHQwRl3MzQeV3lRmi8Yx+A855EE883+IOW7y/Aok3umOUsriKU+HMhQp1bqp5u3i5S/WfSK7yaIN1K1WNKgnKcuSXxZ3OxOyla/vI29CO/WlxqVGsRjHtfYkW9hNjK+o13ChFKMVv3FzU4RpxXNt8lg3u0Ot2trZVNE2abVg+Fxd8p3b7F2Q+PgS1ZEdpdatbGwloGzks2mcXd4ud1L7K/7tP3vA5VSyuOBcXhdFxCS4pdjyZaEu7kYdQvqWl2UritL9K16C7O/HwJ3FelZUJ3Fy1uJeim/nf5I851zVKuq3jqSb82n6K/P/XIor3t1UvbqderzlyWfmrsIRRGKMsUakZOJNEUiaRtAiQhlDQMQyhDDAMAAQwAfQQwEGADICAGAAJjYgJU/pI+KKWo/X6/rfkXaf0kPFFPUfr9f1vyM9eLGBEkRRIzAmAwKEDAGSiLLWk/X4eEvgVXzLWk/X4eEvgJ6M3UaF1Hk2hMEMXUBoYkMAAaEAIYh5ATQDEAhMkJ8wIEZGRkWuBBjaINGVog0SqxSRCSMrRBmFjFJEJIzNGNoyrZ6Hqjs5RpVpNUM5jLn5tv4xfVe065TjWhmOE0k3HOcdjT6p9GeeNGz0bVZWko0q0n5hP0ZYy6ee7rHtX3EHWtce7sJceaCnKNeClTxvY3sJ5WO1PqhLg2ijsthduLrZqM7K6o/7Q0Su81rOb+b/FB/qyO81zZ7S9otn5X+lyjqWi1vnJrFShLsmlxjJfaR4klng2bnZTaXU9ldTV5pNxuOXCrSnxp1Y9kl1+KHnhXPbU7KXehudalv3Onri6mPSpeuuz+JcO3BzyeVwPp/SLrRNuqTnoyhYa1ut1dMqySU+10pdV3HmG2nk4dOtWraRT+TXEZPzlpNbsG/4fsPu5eBqffjLzGLwiafUVxSq21edC5pTo16bxOnUW7KL70Ri+IGVPjyM9KSSa4mBcH2GajxT4lGbnxyTi8Mx8McB7/AqM28RnUSi8swuo3KMIJyk3hRSy2bzSNAqXU4Suo72X6NGPHL7+3wINdYWNfUWtxOFHP0jXPwPUNktkqXyF3V1KNjpNHjVuqv6z7F1lJ9xs7DQtO2btaV7tS8TlHet9Optedqrtf2Y974eJoNo9orzX7mEq+5RtaXCha0eFOiu5dX/E+JN/FkbHanalXdktI0Sk7LRIP6P9e4f2qj/FR5LrlnMcl1WeLb54Fx/V59rFN9OOWZaPjnh144I1qlO3oO4uZNU4rhxw593+YXNaja2zrXTUYRWUm8b3+C7zz3aDXK2rV3FNxt1wS5ZXh0Xd94BtFrVTVrhpPFuuSXBPs9n/7NXBChEyxRuREoomkJIku81ENEhIkaQsDAYCGIChgAwEh4Eh9ABAwEAgAaAQhsAEIYgJ0/pIeKKepfX6/rfkXKX0kPFFPUvr9f1jPXixgXImiEeRMzAmAMCgDoAMCDLWk/XoeEvgVmWtI+vw9WXwJPRl6gHUeTaEPADAQwAAEA0AAAAGQyAuoDEMAEyOCYmQY2iLRkZFoKxNEGjKyDRnBiaItGRoi0ZsViaItGRoi0ZVe0jVZ2Mowqb0rfOVu/Opvtj+a5M6+3rU7qMJUpxlKS4OPKfh393NHn7RYsL2rZVMw9Km3mVNvg+/ufeTxXduLTRGXL/XEr6fqNG9pbynxXNvg4901+fJlqSabTWHzKgo1Z0atOtQqTpVqct6M4ScZRa6p9GetbMeUqz1e2padtzFqpFblLVaUfSiuyrHqu88gfo54cA6ge1bbbB0NQsKVevCld2U1m2v7WSeE+WJ9PVeUeJ7R7JajobnU3XdWcedWnHDgv449PHivA6zYvbjWNkqslYVVVsZv9LZV/SpTXXh0fej1TR9U2Z22wtMqx0rV3zsbmWITf/dz/ACL8v1M/HzBCSaysNFijJJM9e218mdOV1UVOjPTb7m8Q9Cfe48vbHHtPNb3ZrVtOulbXNvFyl8yrCadOSXfz9jWSo1rqYT44RasLC51CS81HcpftJLh7F1N9oeytSrc04Spzu68msQhHKXs/xPRoaHpOzcI1dpK7ndYUo6bayTqP13yivH8R4Y5vY7Yqve1HGzo5ws1biq8RiuuZcku46W51nStloSt9nfN3+qYxPUKkc0qT/wC7j+s+/l4mm2h2qvtYpK0pxhY6XHhCzt+EMfxPnJ+PDuOfa7+JLdXGa7ua97c1Lm7rVK9xVe9OrUlvSk+//WCEXhZ69hjb7SWHJqKy2+xEVLfee/nnvMN/e0NOoutdSW9jKg38f8ObKera1baVTeGp3D5JcceHb48kcBqF/cajXdS4llZyo54L/F94FrW9Yr6tcSlNyVLPCL6+P+HQoRiKETKkakTRFGRCSJJG5ENEkIaKhokLoMoAHgAAABlAAZDIAMWQbAYgyGQATGIAExsQAIGGSCVP6SHiipqX1+v635Fum/0kPWRU1H69X9YnXixgjyJ9CCJozAmAmBQIGMQCZa0f6/Dwl8Coy3o/84Q8JfAk9GXqAdQNoaB8gfYAAgbEADQxIYAIY0AhMkIBLkMBADESEBFiZJkWQRaItExMisbRjaMzRBolgxNEWuBlaItGarE0QaMzRBozilRq1beqqlGbhNcmvh3o6XSdahXUaVVKM+W5ng/UfT1X7DmWiDRB6AsTW9B5WceHcwxhcUcnpusVbaSjXcpwXBTXGSXY/tLuZ09vd0bqnGUJx48E0/Rfd3PuZdGRtvvwShJppqXFPKa55Iyi4tp5Fy44A9J2W8qmpaZawsNeoR1vTFwUK8sVaa/gnz+832rVdh9Zt6Gp0tYvKEaTe/Yzt96um8cFLljhzPGc9W2X7Ft0qi44ysEn0O6u9sp0aE7PZu0jpVs+Eqye9cVF3z6ew5Vzk5Scm25PLk3lyfa2Yoej48sjecZ5LvKJt9mQUsLAqacmkstvgkitqd/aabTcrmUZTjygn17/APBAW+Chv1JKFOPOUn/r8DmNe2nhTU7fTll8pTf5/wCC9potZ1+51KbjFunRXBJcHjs7jVRjwJ6JVJzrVHUqyc5vm2SigijLFG5E0JE0gwSSNSIaRISGaDXEaEiQQwFkEyhgAMAySwRRIoiBITAQDDACAAAAAAAQAAhMkyLIJUvpYesipqX16v6xbpP9JD1kVNR+v1/WJ14sYUTXIguRIzAAAFCQMAfECLLej/X4eEvgU2XNH+vw9WXwJPVZObHgANsgAGgATJCYAMSGAmCBIYAACAAAAF1GGQATENiIELA2AEWiDRkYmRWJoi0ZWiLRMGJoi0Zd0TRnFYWiDRnaIOJLFYWidvXq21Tfoz3W+a5prsa6g0RaM4Oj0/XYVIxp10oPopP0fY+ng+BuKcoVM7j4pZ3XzRwTRas9Qr2uFF79NcoSfLwfNDVdquL5mysli3nh8W0c5Yazb3CUZv8ASPpLhL2PlL4m+sK1CFCo514riuDzn7sBFuD4cSU5woR37iapx5rPN+CNDqm01taNxs4+cqr9Z8X93Je3JyWo6ndajUbr1Huv9VPn49o0dLrO1aipUdNXTDnn4v8AJHJVqtW5qb9ebnL4eBGMTIolwRjEyKI0jJGJqREUiaQJEkjWIaGJEsGgIkuYIAhoYkMBDAZQAAFAPIgAkhMSAAQxIGA2IAABMYMBCGBAhPmS6EXxAdP6SPiirqP16v6xbpL9LD1kVNT+v1/WJ14sYETIImZgQAwKAAEBFlvR/r8PVl8CrJFrSPr8PVl8CT0ZsgJd4+htCJIiNASEGQAEMiMBgAgGLAIYC6gAAIMhgAAQEgIgPAYIIsTRIMAQYmieBYIqGCLRkE0MGJoi0ZmiLRmwYXEi4mdog0TF1gcci3TNuhukwV93uMjq1nDddWpu9m8ye6G6TF1hjAyRiTUSaiXDUVEmoklEaRrGSSJIEiRcANIMDSwaAkMMDCBDwCWBlAAAgGAhgAABQAAAAAAAAAACyHQEAwAQAwABQCDIEDpcKsPWRU1T+cLj1i5T+kh6yKepfzhX9b8ideLGFciRFcia5GYEAMChAAiBMtaR9fh6svgVGXNH+vQ8JfAk9isnUA4gbZCGJAUSQCGgBgDBAMQZGAhiGAhgJgHUWOIwATAkRYDQMSyACGMWCAwGB4EwI4FgkAVFrgRaJg0QY2hYMmBDBj3Q3TI0GCYMW6DiZcAkMGNRGkTwNIuCKQ0hjQwLA0hpAkVBgeAHgBDAAGCBAUAAAAMWBgJjACgENiQDEMTAkIEDAQYAZAhEhAAmMRQgGyLIMlL6SHrIp6l/OFf1vyLdN/pIeKKupfX6/rfkTrxYwLkMI8hmYIgMCgEyQsARZZ0lpahR78r8GVmiVCfmrinP7MkzM+qq9JYlJdjYjLdw3Lmoumc/eYjpWQhtCHkgAzwENlBkBIYANCBASABMAyMWOIwAADqACGAALA2ACGGAABNDACOAwSAgjgOYwAWCOCbACGBjwGAItBgk0IKMACHgIQ0gwNIBYHgYFwIaDAwAWBiyA0IaABAMMAJDECAl0BCGigwGBDyAhMYmAIMjFgBgxAQAAHUAEMWAEIkxYAnQWa1NfxIpX0t69rv+Nmxsl+nUnyinJmolLflKXVtsz14sNEiKJIkAAsAUAxBkBMg+JN8mQM1Y21SXnrehW7Y7svFGIWmT85Tq2z5v04eKGb9msgAAoA6gADAFxGAIYCAYCABgAAAMA6AAAAANIQIBgLI+gCAAAMAxgAhDEAxcxgBHqMGCAAxxAfQBDAYCAGAACAMAMBdRgDEMAAAYAAAACGAwEAxNFAAAACGACGIYEWGRsTIGIAABgJgAhhhvgllsCcn5mwr1P1p/o4+3makv6tNRdK3i+FNZl6zKCMdX7WRNciRFEhAgACgDAYBAJkGTZFmVOjVlRqwqQ4Si8o2twoyUK1P6KosrufVGnL+mXEVvW1d4pVOT+zLtLzf8LEsjJ1acqU3GS4ogbZAAMgAQmPBQwYxACDoAMBAA0ADyJggHgAAoAACAAYgBDBAAAAlzKBgMRAIATGBECTQAIBiAMAAJACGAALA8APBRHAwGhgQDEAsjyGOwEiAAAAATARRIQBgAENiABiGAAAdAATARAAAgGxIkIAM9Bxo053FRejD5q7ZEKNN1ZqK9r7EVNRuY1ZxpUfoafBfxPtFuCpObqTlOTzKTywQkM5tJDYkM0hMB4AgYkIZQMTQxMlEAYxMysbSzuI3NNUK0sVY8Kc317mKUXGTjJYa6GrNpbXcK8VSu5bs1wjV/Jm+et+qliIGSrRnSlia8H0ZAqEMQFDGuQkMAAQNgPoHISYPmAxrAgQEhAIBgDBAAAJASQmGQAEMQdAH0FgEHUAQxAgGAAACAEAAAANAIAGPoIGAAAAAIQIBgAFAJDEAxYGA0CAMiIAYZFkoAyAgGAAAdAACBMBiAMEqcJTmowWWydKlKo3u8lzb5Iw3V7CnB0bR8XwlU7e5C3PQX1yqMJW9B5b+kmvgjWgNHO3WvDQxIZYhgAFAAmBAIYkMoBMMgQLoIYEERYGwM4q3aX86MfN1I+do/ZfTwZcgqVws21RN/YlwkjT9BcVhrg0anVhjayi4PEk0+8iYKOpV4RUau7Wh2TXH7ywruzqY34VKMv4fSRr5SpgDJkj8nn8y6p+EuBNW+eKq0WvXNIr5Eyz8mk/8AiUvfF8ml+0pe+BgQ8mZW0v2lL3wdtL9pS98YMIZM/wAml+0pe+L5NLP0lL3wMOR5M3yWX7Sj74fJ5L/iUvfAwgZ/k0ulSl74vk0v2lL3wMQsmb5PL9pS98btpftKXvgYB9DN8ml+0pe+HyaX7Sl74GEDP8ml+0pe+HyaX7Sl74GADM7aX7Sl74/k8vt0vfLgwAzN8ml9ul74fJpfbpe+QYQM3yeX7Sl74fJ5ftKXvgYQM3yaX7Sl74fJpftKXvlGEDN8ml+0pe+L5NL7dL3yDEBl+TS5b9L3x/J5fbpe+BiyBl8w/t0vfH5iX26XvlwYEHUzfJ5fbpe+L5PL7dL3xgwgjM7aX26Xvj+Ty+3S98gxAZvk0vt0vfF8nl9ul75RhYGf5NL7dL3yLtpfbpe+iDEBmVtP7dL3x/JZ/bpe+BgF1M/yaf26XvgrWf26XvgYRMsfJZ/bpe+hO1l9ul74GDIGf5LP7dL3w+Sz+3S98uDAMy/Jpfbpe+h+Yx86rSX9cgwDwTfyaH0l1T8I8THO+taf0cKlV9svRQ2QTjCU3iKbfcOoqNtxuZ+l0pw4tlOrqNeonGLVKHZBY/Ep83xM3v8AFxbur6pcR3IpU6K/Uj18e0qiSJIx76oSJJCXIZYgGIZoACDIAwIsCBjyIAAYgKAfQAZMEQwPA8EwQwJolgGiYuoYETwGCYuoBgk0LAwJJdgsLPIk0xpDBHHcDXcieBNDBHAYXYiQNDERaXYGF2DwPAxUWu5A13EmgwMRDC7EPdXYiWAwMEcIMLsJYDAwRwuwMdyJYDqFRaWOSDCxyRLAboxEUs9A3e5E8CaGCOF2BjuJYGkMEWu5Cx3E8CaGGo47kPC7EPAYGCLS7AS7iWB4GCOO5CaXYvuJ4DAwQSXYhtdyJYDAxUMLsFjuMmBNDE1FeA8dyHgeBghgMIlgMDFRx3CwuxE8AMRDHcGO4ngMDFQx3IMIngGhgjhdiDC7ESSDAwRx3IaRJLgGBiIjRLAYGLpASSDBU0kNAhlxAgADQBiAADoIYEQGAAAAQAABQwYAAIYAQAgABMQAQAgAB4HgAAWAwAAAYAAAaWQAAaFgAABpAADwLAAAMMAACGAAMWAABcBsAAEgwAAPAsAACwMAAMDwAAGAAADAsAABgMAACaBAABgAAAAAAAAABIeAAASHgAABgAAIAKAfUAKAQAACAAAAABoAAD//2Q==',    color: '#e09848' },
  { role: 'field',    label: 'Field Control',  ic: 'nuclear-gauge', icon: '',  img: 'assets/icon-nuclear-gauge.png', color: '#60a5fa' },
  { role: 'lab',      label: 'Soil & Aggregate',     ic: 'sieve', icon: '',  img: 'assets/icon-sieve-stack.png',      color: '#34d399' },
  { role: 'concrete', label: 'Concrete',         ic: 'cylinder', icon: '',  img: 'assets/icon-compression-press.png',    color: '#a78bfa' },
];

let _stUsersCache = null;  // single shared user cache (replaces _allUsersCache & _cachedUsers)

// Show the overlay — always start at lab picker
async function signOutUser() {
  const pending = typeof getPendingSyncCount === 'function' ? getPendingSyncCount() : 0;
  if (pending > 0) {
    const detail = typeof describePendingSyncQueues === 'function' ? describePendingSyncQueues() : '';
    const msg = 'You have unsynced data on this device' + (detail ? ' (' + detail + ')' : '') + '. Sign out anyway?';
    if (!confirm(msg)) return;
  }
  if (window.LabTrakTickets && typeof window.LabTrakTickets.clearLocal === 'function') {
    window.LabTrakTickets.clearLocal();
  }
  const setup = document.getElementById('setupOverlay');
  if (setup) setup.style.display = 'none';
  await showUserLogin();
}

function showUserLogin(linkError) {
  navResetHistory();
  document.getElementById('userOverlay').classList.add('open');
  navUpdateBackButton();
  _stUsersCache = null;
  sessionStorage.removeItem('st_current_user');
  currentUser = null;
  const badge = document.getElementById('userBadge');
  if (badge) badge.style.display = 'none';
  refreshSessionActionsUI();
  if (isAuthRequired()) {
    const message = typeof linkError === 'string' ? linkError : '';
    return authSignOut().then(() => showAuthSignInPanel(message));
  }
  showLabPicker();
}

async function showLabPicker() {
  hideAllLoginPanels();
  document.getElementById('labPickerPanel').style.display   = 'block';

  if (!_stUsersCache) { _stUsersCache = await getUsers(); }
  const users = _stUsersCache;

  // Build dynamic tiles: base + section_admin + custom teams
  const customTeams = loadCustomTeams();
  const dynamicTiles = [...LAB_PICKER];
  if (users.some(u => u.role === 'section_admin')) {
    dynamicTiles.push({ role: 'section_admin', label: 'Section Admin', icon: 'S', color: '#fb923c', img: LAB_PICKER[0].img });
  }
  if (users.some(u => u.role === 'supplier')) {
    dynamicTiles.push({ role: 'supplier', label: 'Concrete Supplier', icon: '', color: '#d4a017', img: 'assets/icon-compression-press.png' });
  }
  if (users.some(u => u.role === 'pm')) {
    dynamicTiles.push({ role: 'pm', label: 'Project Manager', icon: '', color: '#4a90e2', img: 'assets/icon-compression-press.png' });
  }
  if (users.some(u => u.role === 'ccrl')) {
    dynamicTiles.push({ role: 'ccrl', label: 'CCRL Assessor', icon: '', color: '#0f6e6a', img: 'assets/icon-sieve-stack.png' });
  }
  if (users.some(u => u.role === 'core')) {
    dynamicTiles.push({ role: 'core', label: 'Core Driller', icon: '', color: '#a855f7', img: 'docs/r18-reference/core-drill-icon-128.png' });
  }
  if (users.some(u => u.role === 'consultant')) {
    dynamicTiles.push({ role: 'consultant', label: 'Consultant', icon: '', color: '#14b8a6', img: 'assets/icon-compression-press.png' });
  }
  customTeams.forEach(t => {
    if (users.some(u => u.role === t.id)) {
      dynamicTiles.push({ role: t.id, label: t.name, icon: t.icon || '', color: t.color || '#94a3b8', img: LAB_PICKER[0].img });
    }
  });

  // Count per role
  const counts = {};
  dynamicTiles.forEach(lab => {
    counts[lab.role] = users.filter(u => u.role === lab.role).length;
  });

  const grid = document.getElementById('labPickerGrid');
  grid.innerHTML = dynamicTiles.map(lab => `
    <div class="lab-tile" onclick="showUsersForLab('${lab.role}')"
         style="${counts[lab.role] ? '' : 'opacity:0.45;'}">
      <div class="lab-tile-img-wrap">
        ${lab.ic ? window.LTIcons.svg(lab.ic, { size: 52, stroke: 1.2, cls: 'lab-tile-img' }) : `<img src="${lab.img}" class="lab-tile-img" alt="${lab.label}">`}
      </div>
      <div class="lab-tile-name" style="color:${counts[lab.role] ? 'var(--text)' : 'var(--muted)'}">${lab.label}</div>
      <div class="lab-tile-count" style="color:${counts[lab.role] ? (lab.color||'var(--gold)') : 'var(--muted)'}">${counts[lab.role] ? counts[lab.role] + ' user' + (counts[lab.role]>1?'s':'') : 'no users'}</div>
    </div>
  `).join('');
}

async function showUsersForLab(role) {
  const customTeams = loadCustomTeams();
  const allTiles = [...LAB_PICKER,
    { role:'section_admin', label:'Section Admin', icon:'S', color:'#fb923c', img:LAB_PICKER[0].img },
    { role:'supplier', label:'Concrete Supplier', icon:'', color:'#d4a017', img:'assets/icon-compression-press.png' },
    { role:'pm', label:'Project Manager', icon:'', color:'#4a90e2', img:'assets/icon-compression-press.png' },
    { role:'ccrl', label:'CCRL Assessor', icon:'', color:'#0f6e6a', img:'assets/icon-sieve-stack.png' },
    { role:'core', label:'Core Driller', icon:'', color:'#a855f7', img:'docs/r18-reference/core-drill-icon-128.png' },
    { role:'consultant', label:'Consultant', icon:'', color:'#14b8a6', img:'assets/icon-compression-press.png' },
    ...customTeams.map(t => ({ role:t.id, label:t.name, icon:t.icon||'', color:t.color||'#94a3b8', img:LAB_PICKER[0].img }))
  ];
  const lab = allTiles.find(l => l.role === role) || { role, label: role, icon: '', color: 'var(--gold)', img: LAB_PICKER[0].img };

  if (!_stUsersCache) _stUsersCache = await getUsers();
  const filtered = _stUsersCache.filter(u => u.role === role);

  hideAllLoginPanels();
  document.getElementById('userSelectPanel').style.display = 'block';

  const label = document.getElementById('userSelectLabLabel');
  if (label) { label.textContent = (lab.icon ? lab.icon + ' ' : '') + lab.label; label.style.color = lab.color; }
  const countEl = document.getElementById('userSelectCount');
  if (countEl) countEl.textContent = filtered.length + ' user' + (filtered.length !== 1 ? 's' : '');

  const el = document.getElementById('userListEl');
  if (!filtered.length) {
    el.innerHTML = '<p style="color:var(--muted);font-family:var(--mono);font-size:11px;text-align:center;padding:20px;">No users in this lab yet.<br>Add users in <i class="lti lti-settings" aria-hidden="true"></i> Config.</p>';
    return;
  }
  el.innerHTML = filtered.map(u => {
    const rd = ROLE_DEFS[u.role] || ROLE_DEFS.admin;
    return `<div class="user-btn" onclick="selectUserForLogin('${u.id}')">
      <div class="user-avatar" style="background:${u.color || rd.color};">${u.initials || (u.name||'?')[0].toUpperCase()}</div>
      <div class="user-btn-info">
        <div class="user-btn-name">${u.name}</div>
        <div class="user-btn-role">${rd.label.toUpperCase()}</div>
      </div>
      <div class="user-btn-arrow">→</div>
    </div>`;
  }).join('');
}

function showUserSelectPanel() { showLabPicker(); }

async function selectUserForLogin(id) {
  const users = _stUsersCache || await getUsers();
  const user = users.find(u => u.id === id);
  if (!user) return;
  await loginUser(user);
}

// ── Log in a user ──────────────────────────────────────────────
async function loginUser(user, silent = false) {
  if (supplierMustSetPassword(user)) {
    currentUser = null;
    try { sessionStorage.removeItem('st_current_user'); } catch (e) {}
    showSupplierPasswordPanel(user);
    return;
  }
  const safeUser = sessionUserRecord(user);
  currentUser = safeUser;
  _notesScope = 'mine'; // reset to personal view on each login
  // Restore last project filter for this user
  try {
    const _lpd = sessionStorage.getItem('st_lp_' + user.id);
    if (_lpd) { const _lpo = JSON.parse(_lpd); currentProjectFilter = _lpo.contract; currentProjectName = _lpo.name; }
  } catch {}
  sessionStorage.setItem('st_current_user', JSON.stringify(safeUser));
  if (typeof clearGeoTrakOfficeCache === 'function') clearGeoTrakOfficeCache();
  document.getElementById('userOverlay').classList.remove('open');
  if (typeof loadContrakAccess === 'function') await loadContrakAccess();
  applyRoleUI(user.role);
  if (typeof renderDashboard === 'function') renderDashboard();
  refreshSessionActionsUI();
  _loadCalNotes().then(function() {
    const g = document.getElementById('dash-cal-grid');
    if (g) _renderDashCal();
  });
  if (!silent) showToast(`Welcome, ${user.name} ✓`, 'success');
  if (typeof kickoffLabtrakLiveLists === 'function') kickoffLabtrakLiveLists();
  else if (samplesReadAllowed()) loadSamples();
  refreshProjectAdminUI();
  if (typeof runPostAuthBackgroundSync === 'function') void runPostAuthBackgroundSync();
  else if (db && typeof pullAndMergeConcreteSets === 'function') {
    Promise.resolve()
      .then(() => (typeof pushLeftoverLabtrakLocalRows === 'function' ? pushLeftoverLabtrakLocalRows() : flushConcreteSyncQueue()))
      .then(() => pullAndMergeConcreteSets())
      .catch(e => console.warn('concrete login sync:', e));
  }
  // Refresh approval badge after the path and samples have loaded
  ensureApprovalRoutes().then(() => refreshApprovalBadge()).catch(() => {});
  if (typeof loadRequestTags === 'function') loadRequestTags().catch(() => {});
  if (typeof loadMixDesigns === 'function') loadMixDesigns().catch(() => {});
  if (typeof loadSupplierProfiles === 'function') loadSupplierProfiles().catch(() => {});
  const grantPulls = [];
  if (typeof pullGeoTrakAccess === 'function') grantPulls.push(pullGeoTrakAccess());
  if (grantPulls.length) Promise.all(grantPulls).catch(() => {});
}

// ── Apply role to UI ───────────────────────────────────────────
function applyRoleUI(role) {
  const rd = ROLE_DEFS[role] || ROLE_DEFS.admin;
  setTimeout(initModuleCardImages, 50);
  // Hide soil-lab stats bar for admins
  const _tsb = document.getElementById('topbar-status');
  if (_tsb) _tsb.style.display = (role === 'admin') ? 'none' : '';

  // Determine effective tabs:
  // section_admin and custom roles with restricted_hubs use per-user config
  let effectiveTabs = (rd.tabs || []).slice();
  if (role === 'ccrl') effectiveTabs = ['r18'];
  else if (role === 'core') effectiveTabs = ['coredrill'];
  else if (role === 'consultant') effectiveTabs = ['projects'];
  else if (currentUser && currentUser.restricted_hubs && currentUser.restricted_hubs.length > 0) {
    // Always include home + projects for navigation
    effectiveTabs = ['home', 'projects', ...currentUser.restricted_hubs];
    // E-Ticketing used to be the Concrete "Loads" tab: anyone restricted to Concrete keeps it.
    // Supplier / PM / CCRL / core never get it (their roles are handled above / in switchView).
    if (['admin', 'section_admin', 'field', 'lab', 'concrete'].includes(role)
        && (effectiveTabs.includes('conchub') || effectiveTabs.includes('concrete'))
        && !effectiveTabs.includes('etickets')) {
      effectiveTabs.push('etickets');
    }
  }
  effectiveTabs = effectiveTabs.filter(t => t !== 'labmap');
  if ((ROLE_HOME[role] || 'home') === 'home' && !effectiveTabs.includes('maptrak')) {
    effectiveTabs.push('maptrak');
  }

  // Map of view → rail item id
  const railMap = {
    home: 'ri-home', maptrak: 'ri-maptrak', projects: 'ri-projects', dashboard: 'ri-dashboard',
    fieldcontrol: 'ri-fieldcontrol', coredrill: 'ri-coredrill', scan: 'ri-scan', labarrival: 'ri-labarrival',
    soillab: 'ri-soillab', concrete: 'ri-concrete', etickets: 'ri-etickets', appsources: 'ri-appsources',
    fieldhub: 'ri-fieldhub', labhub: 'ri-labhub', conchub: 'ri-conchub',
    hotmix: 'ri-hotmix', precast: 'ri-precast', chemlab: 'ri-chemlab', r18: 'ri-r18',
  };

  // Show/hide rail items based on effective tabs
  Object.entries(railMap).forEach(([view, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = effectiveTabs.includes(view) ? '' : 'none';
  });
  const homeTileTabs = {
    'home-app-soil': ['labhub', 'soillab'],
    'home-app-concrete': ['conchub', 'concrete'],
    'home-app-etickets': ['etickets'],
    'home-app-field': ['fieldhub', 'fieldcontrol'],
    'home-app-core': ['coredrill'],
    'home-app-projects': ['projects'],
    'home-app-sources': ['appsources'],
    'home-app-scan': ['scan'],
    'home-app-map': ['maptrak'],
    'home-app-r18': ['r18'],
    'home-app-samples': ['dashboard'],
    'home-app-arrival': ['labarrival'],
  };
  const restricted = currentUser && currentUser.restricted_hubs && currentUser.restricted_hubs.length > 0;
  const openHome = role === 'admin' || (role === 'section_admin' && !restricted);
  const adminHomeViews = ['labhub', 'conchub', 'etickets', 'fieldhub', 'projects', 'appsources', 'scan'];
  Object.entries(homeTileTabs).forEach(([id, tabs]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const allowed = tabs.some(t => effectiveTabs.includes(t)) || (openHome && adminHomeViews.includes(el.dataset.view));
    el.hidden = !allowed;
  });
  const contrakTile = document.getElementById('home-app-contrak');
  if (contrakTile) contrakTile.hidden = !userCanOpenConTrak(currentUser);
  const geotrakTile = document.getElementById('home-app-geotrak');
  if (geotrakTile) geotrakTile.hidden = !userCanOpenGeoTrak(currentUser);

  const specsBtn = document.getElementById('queueSpecsBtn');
  if (specsBtn) specsBtn.hidden = !roleCanUseSoilModule();

  syncMobileNav();
  refreshProjectAdminUI();

  refreshSessionActionsUI();

  const settingsBtn = document.getElementById('btnAppSettings');
  const searchBtn = document.querySelector('.btn-cmd-search');
  if (settingsBtn) settingsBtn.hidden = role === 'ccrl';
  if (searchBtn) {
    const hideSearch = role === 'ccrl' || role === 'core' || role === 'consultant';
    searchBtn.hidden = hideSearch;
    searchBtn.style.display = hideSearch ? 'none' : '';
  }
  if (typeof lockCcrlR18Writes === 'function') lockCcrlR18Writes();
  if (typeof restoreHomeTileOrder === 'function') restoreHomeTileOrder();
  if (typeof updateGuidedHelpVisibility === 'function') updateGuidedHelpVisibility();

  // Navigate to role home
  switchView(ROLE_HOME[role] || 'home', { skipHistory: true });
  navResetHistory();
}

// Hub restrictions stored in localStorage to avoid needing a Supabase column migration
function _getHubRestrictStore() {
  try { return JSON.parse(localStorage.getItem('st_hub_restrictions') || '{}'); } catch { return {}; }
}
function _saveHubRestrictStore(map) {
  localStorage.setItem('st_hub_restrictions', JSON.stringify(map));
  sharedOfficeSave('hub_restrictions', { map: map });
}
// Merge stored hub restrictions into a users array
function _mergeHubRestrictions(users) {
  const store = _getHubRestrictStore();
  return users.map(u => store.hasOwnProperty(u.id) ? { ...u, restricted_hubs: store[u.id] } : u);
}
