
"use strict";

const BlockHostAdmin = (() => {
    const $ = id => document.getElementById(id);

    let isAdmin = false;
    let editingPlanId = null;
    let editingPromoId = null;

    function message(id, text) {
        const element = $(id);
        if (element) element.textContent = text || "";
    }

    function showAdminView() {
        $("homeView").hidden = true;
        $("authView").hidden = true;
        $("panelView").hidden = true;
        $("adminView").hidden = false;
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function showHomeView() {
        $("adminView").hidden = true;
        $("homeView").hidden = false;
        $("authView").hidden = true;
        $("panelView").hidden = true;
    }

    async function checkAccess() {
        const button = $("adminOpenBtn");

        try {
            const result = await BlockHostAPI.adminMe();
            isAdmin = result.admin === true;

            button.hidden = !isAdmin;

            if (isAdmin) {
                $("adminWelcome").textContent =
                    `Logged in as ${result.username}`;
            }
        } catch {
            isAdmin = false;
            button.hidden = true;
        }

        return isAdmin;
    }

    async function open() {
        if (!await checkAccess()) {
            message("adminMessage", "Administrator access required.");
            return;
        }

        showAdminView();
        await refresh();
    }

    function close() {
        showHomeView();
    }

    async function refresh() {
        message("adminMessage", "Loading admin data...");

        try {
            await Promise.all([
                loadStats(),
                loadPlans(),
                loadPromos(),
                loadSettings()
            ]);

            message("adminMessage", "");
        } catch (error) {
            message("adminMessage", error.message);
        }
    }

    async function loadStats() {
        const stats = await BlockHostAPI.adminStats();

        $("adminUsers").textContent = stats.users ?? 0;
        $("adminServers").textContent = stats.servers ?? 0;
        $("adminPlansCount").textContent = stats.plans ?? 0;
        $("adminPromosCount").textContent = stats.promoCodes ?? 0;
        $("adminNodeStatus").textContent =
            stats.nodeAvailable ? "Online" : "Offline";
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    async function loadPlans() {
        const result = await BlockHostAPI.adminPlans();
        const plans = Array.isArray(result.plans) ? result.plans : [];
        const list = $("adminPlanList");

        list.replaceChildren();

        if (plans.length === 0) {
            list.textContent = "No plans created yet.";
            return;
        }

        plans.forEach(plan => {
            const row = document.createElement("div");
            row.className = "admin-list-row";

            const info = document.createElement("div");
            info.innerHTML = `
                <strong>${escapeHTML(plan.name)}</strong>
                <small>
                    ${escapeHTML(plan.game)} ·
                    €${(Number(plan.price_cents) / 100).toFixed(2)} ·
                    ${escapeHTML(plan.memory_mb)} MB RAM ·
                    ${escapeHTML(plan.storage_gb)} GB
                </small>
                <small>${Number(plan.active) === 1 ? "Active" : "Inactive"}</small>
            `;

            const actions = document.createElement("div");
            actions.className = "admin-row-actions";

            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "open-panel";
            edit.textContent = "Edit";
            edit.addEventListener("click", () => editPlan(plan));

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "stop";
            remove.textContent = "Delete";
            remove.addEventListener("click", () => deletePlan(plan.id));

            actions.append(edit, remove);
            row.append(info, actions);
            list.appendChild(row);
        });
    }

    function editPlan(plan) {
        editingPlanId = Number(plan.id);

        $("adminPlanId").value = plan.id;
        $("adminPlanGame").value = plan.game;
        $("adminPlanName").value = plan.name;
        $("adminPlanDescription").value = plan.description || "";
        $("adminPlanPrice").value =
            (Number(plan.price_cents) / 100).toFixed(2);
        $("adminPlanMemory").value = plan.memory_mb;
        $("adminPlanStorage").value = plan.storage_gb;

        $("adminPlanSubmit").textContent = "Save changes";
        $("adminPlanCancel").hidden = false;

        $("adminPlanForm").scrollIntoView({ behavior: "smooth" });
    }

    function resetPlanForm() {
        editingPlanId = null;
        $("adminPlanForm").reset();
        $("adminPlanId").value = "";
        $("adminPlanSubmit").textContent = "Create plan";
        $("adminPlanCancel").hidden = true;
        message("adminPlanMessage", "");
    }

    async function submitPlan(event) {
        event.preventDefault();

        const price = Number($("adminPlanPrice").value);

        const plan = {
            game: $("adminPlanGame").value,
            name: $("adminPlanName").value.trim(),
            description: $("adminPlanDescription").value.trim(),
            priceCents: Math.round(price * 100),
            memoryMb: Number($("adminPlanMemory").value),
            storageGb: Number($("adminPlanStorage").value)
        };

        if (
            !Number.isFinite(price) ||
            !Number.isSafeInteger(plan.priceCents) ||
            !Number.isInteger(plan.memoryMb) ||
            !Number.isInteger(plan.storageGb)
        ) {
            message("adminPlanMessage", "Please enter valid plan values.");
            return;
        }

        try {
            if (editingPlanId !== null) {
                const existing = await BlockHostAPI.adminPlans();
                const current = existing.plans.find(
                    item => Number(item.id) === editingPlanId
                );

                if (!current) {
                    throw new Error("Plan not found.");
                }

                plan.active = Number(current.active) === 1;

                await BlockHostAPI.adminUpdatePlan(editingPlanId, plan);
                message("adminPlanMessage", "Plan updated.");
            } else {
                await BlockHostAPI.adminCreatePlan(plan);
                message("adminPlanMessage", "Plan created.");
            }

            resetPlanForm();
            await loadPlans();
            await loadStats();
        } catch (error) {
            message("adminPlanMessage", error.message);
        }
    }

    async function deletePlan(id) {
        if (!confirm("Are you sure you want to delete this plan?")) return;

        try {
            await BlockHostAPI.adminDeletePlan(id);
            await loadPlans();
            await loadStats();
            message("adminPlanMessage", "Plan deleted.");
        } catch (error) {
            message("adminPlanMessage", error.message);
        }
    }

    async function loadPromos() {
        const result = await BlockHostAPI.adminPromos();
        const promos = Array.isArray(result.promos) ? result.promos : [];
        const list = $("adminPromoList");

        list.replaceChildren();

        if (promos.length === 0) {
            list.textContent = "No promo codes created yet.";
            return;
        }

        promos.forEach(promo => {
            const row = document.createElement("div");
            row.className = "admin-list-row";

            const info = document.createElement("div");
            info.innerHTML = `
                <strong>${escapeHTML(promo.code)}</strong>
                <small>
                    ${escapeHTML(promo.discount_percent)}% discount ·
                    ${escapeHTML(promo.uses)} uses
                </small>
                <small>${Number(promo.active) === 1 ? "Active" : "Inactive"}</small>
            `;

            const actions = document.createElement("div");
            actions.className = "admin-row-actions";

            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "open-panel";
            edit.textContent = "Edit";
            edit.addEventListener("click", () => editPromo(promo));

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "stop";
            remove.textContent = "Delete";
            remove.addEventListener("click", () => deletePromo(promo.id));

            actions.append(edit, remove);
            row.append(info, actions);
            list.appendChild(row);
        });
    }

    function editPromo(promo) {
        editingPromoId = Number(promo.id);

        $("adminPromoId").value = promo.id;
        $("adminPromoCode").value = promo.code;
        $("adminPromoCode").disabled = true;
        $("adminPromoDiscount").value = promo.discount_percent;
        $("adminPromoMaxUses").value = promo.max_uses ?? "";

        $("adminPromoExpiry").value = promo.expires_at
            ? String(promo.expires_at).slice(0, 10)
            : "";

        $("adminPromoSubmit").textContent = "Save changes";
        $("adminPromoCancel").hidden = false;

        $("adminPromoForm").scrollIntoView({ behavior: "smooth" });
    }

    function resetPromoForm() {
        editingPromoId = null;
        $("adminPromoForm").reset();
        $("adminPromoId").value = "";
        $("adminPromoCode").disabled = false;
        $("adminPromoSubmit").textContent = "Create promo";
        $("adminPromoCancel").hidden = true;
        message("adminPromoMessage", "");
    }

    async function submitPromo(event) {
        event.preventDefault();

        const maxUsesValue = $("adminPromoMaxUses").value;
        const expiryValue = $("adminPromoExpiry").value;

        const promo = {
            code: $("adminPromoCode").value.trim().toUpperCase(),
            discountPercent: Number($("adminPromoDiscount").value),
            maxUses: maxUsesValue === "" ? null : Number(maxUsesValue),
            expiresAt: expiryValue
                ? new Date(`${expiryValue}T23:59:59.000Z`).toISOString()
                : null
        };

        if (
            !Number.isInteger(promo.discountPercent) ||
            (promo.maxUses !== null && !Number.isInteger(promo.maxUses))
        ) {
            message("adminPromoMessage", "Please enter valid promo values.");
            return;
        }

        try {
            if (editingPromoId !== null) {
                const result = await BlockHostAPI.adminPromos();
                const current = result.promos.find(
                    item => Number(item.id) === editingPromoId
                );

                if (!current) {
                    throw new Error("Promo code not found.");
                }

                promo.active = Number(current.active) === 1;

                await BlockHostAPI.adminUpdatePromo(editingPromoId, promo);
                message("adminPromoMessage", "Promo code updated.");
            } else {
                await BlockHostAPI.adminCreatePromo(promo);
                message("adminPromoMessage", "Promo code created.");
            }

            resetPromoForm();
            await loadPromos();
            await loadStats();
        } catch (error) {
            message("adminPromoMessage", error.message);
        }
    }

    async function deletePromo(id) {
        if (!confirm("Are you sure you want to delete this promo code?")) return;

        try {
            await BlockHostAPI.adminDeletePromo(id);
            await loadPromos();
            await loadStats();
            message("adminPromoMessage", "Promo code deleted.");
        } catch (error) {
            message("adminPromoMessage", error.message);
        }
    }

    async function loadSettings() {
        const result = await BlockHostAPI.adminSettings();
        const settings = result.settings || {};

        $("adminSiteName").value = settings.siteName || "";
        $("adminDescription").value = settings.description || "";
        $("adminAnnouncement").value = settings.announcement || "";
    }

    async function saveSettings(event) {
        event.preventDefault();

        const settings = {
            siteName: $("adminSiteName").value.trim(),
            description: $("adminDescription").value.trim(),
            announcement: $("adminAnnouncement").value.trim()
        };

        try {
            await BlockHostAPI.adminSaveSettings(settings);
            message("adminSettingsMessage", "Settings saved successfully.");
        } catch (error) {
            message("adminSettingsMessage", error.message);
        }
    }

    async function changePassword(event) {
        event.preventDefault();

        const currentPassword = $("adminCurrentPassword").value;
        const newPassword = $("adminNewPassword").value;
        const founderKey = $("adminFounderKey").value;

        try {
            await BlockHostAPI.adminChangePassword({
                currentPassword,
                newPassword,
                founderKey
            });

            $("adminPasswordForm").reset();
            message(
                "adminPasswordMessage",
                "Password changed. Please log in again with your new password."
            );

            await BlockHostAPI.logout();
        } catch (error) {
            message("adminPasswordMessage", error.message);
        }
    }

    function initialize() {
        $("adminOpenBtn").addEventListener("click", open);
        $("adminBackBtn").addEventListener("click", close);

        $("adminPlanForm").addEventListener("submit", submitPlan);
        $("adminPlanCancel").addEventListener("click", resetPlanForm);

        $("adminPromoForm").addEventListener("submit", submitPromo);
        $("adminPromoCancel").addEventListener("click", resetPromoForm);

        $("adminSettingsForm").addEventListener("submit", saveSettings);
        $("adminPasswordForm").addEventListener("submit", changePassword);

        window.addEventListener("blockhost:login", checkAccess);

        window.addEventListener("blockhost:logout", () => {
            isAdmin = false;
            $("adminOpenBtn").hidden = true;
            $("adminView").hidden = true;
        });
    }

    initialize();

    return {
        open,
        close,
        checkAccess,
        refresh
    };
})();
