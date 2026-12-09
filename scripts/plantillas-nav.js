(function () {
  function syncPlantillasNav() {
    const isAdmin = typeof sessionRole === 'function' && sessionRole() === 'admin';
    const link = document.getElementById('btn-nav-plantillas');
    if (link) {
      link.hidden = !isAdmin;
      link.style.display = isAdmin ? '' : 'none';
    }
    if (typeof syncSidebarGroups === 'function') syncSidebarGroups();

    if (document.getElementById('tpl-root')) {
      for (const id of ['gestion-label', 'gestion-items']) {
        const el = document.getElementById(id);
        if (el) el.hidden = !isAdmin;
      }
      const session = typeof getCurrentSession === 'function' ? getCurrentSession() : null;
      if (session) {
        const name = session.name || 'Usuario';
        const initials = name.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase();
        const avatar = document.getElementById('display-avatar');
        const userName = document.getElementById('display-user-name');
        const roleBadge = document.getElementById('display-user-role');
        if (avatar) avatar.textContent = initials || '—';
        if (userName) userName.textContent = name;
        if (roleBadge) {
          roleBadge.textContent = isAdmin ? 'Admin' : (session.role || '');
          roleBadge.className = 'user-role-badge ' + (isAdmin ? 'badge-admin' : 'badge-colab');
        }
      }
      const toggleBtn = document.getElementById('plantillas-sidebar-toggle');
      if (toggleBtn && typeof toggleSidebar === 'function') toggleBtn.onclick = () => toggleSidebar();
      const mobileToggleBtn = document.getElementById('plantillas-mobile-toggle');
      if (mobileToggleBtn && typeof toggleSidebar === 'function') mobileToggleBtn.onclick = () => toggleSidebar();
      const logoutBtn = document.getElementById('btn-logout');
      if (logoutBtn && typeof logout === 'function') logoutBtn.onclick = () => logout();
      const themeBtn = document.getElementById('plantillas-theme-toggle');
      if (themeBtn && typeof toggleTheme === 'function') themeBtn.onclick = () => toggleTheme();
      const zonasBtn = document.getElementById('btn-nav-zonas');
      if (zonasBtn) zonasBtn.onclick = () => localStorage.setItem('navTarget', 'zonas');
      const usersBtn = document.getElementById('btn-nav-users');
      if (usersBtn) usersBtn.onclick = () => localStorage.setItem('navTarget', 'users');
    }
  }

  document.addEventListener('DOMContentLoaded', syncPlantillasNav);
})();
